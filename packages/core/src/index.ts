import { OnyxError } from "./errors.js";
import {
  resolveNamedResult,
  selectSignature,
  type NamedResultSchema,
} from "./named-types.js";
import { decodeStructured, type StructuredRead } from "./structured.js";
import { decodeBase64, isRecord, readInlineString, readInt64 } from "./wire.js";

export { OnyxError, type OnyxErrorKind } from "./errors.js";
export { encodeStringArgument } from "./wire.js";
export {
  encodeInt64Argument,
  type StructuredRead,
  type StructuredValue,
} from "./structured.js";
export {
  ClientEmissionError,
  emitTypeScriptClient,
  emitTypeScriptDeclarations,
  type DeclarationDiagnostic,
  type TypeScriptDeclarations,
} from "./declarations.js";
export type {
  NamedResultSchema,
  NamedTypeSchema,
  SchemaField,
  StructSchema,
  TypeSchema,
} from "./named-types.js";

export interface SignatureField {
  readonly name: string;
  readonly type: string;
}

export interface FunctionSignature {
  readonly name: string;
  readonly params: readonly SignatureField[];
  readonly results: readonly SignatureField[];
}

export type Scalar = string | bigint;
export type ScalarResultType = "string" | "int64";

export interface ScalarResultSchema {
  readonly realmPath: string;
  readonly signature: FunctionSignature;
  readonly scalarType: ScalarResultType;
}

export type ResultSchema = NamedResultSchema | ScalarResultSchema;

const structuredReadAttempts = 12;
const structuredReadBudgetMs = 45_000;

export interface OnyxClientOptions {
  /** Deadline for receiving the response body, in milliseconds. Defaults to 20,000. */
  readonly timeoutMs?: number;
}

export class OnyxClient {
  readonly #rpcUrl: string;
  readonly #timeoutMs: number;

  constructor(rpcUrl: string, { timeoutMs = 20_000 }: OnyxClientOptions = {}) {
    const url = new URL(rpcUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new TypeError("RPC URL must use HTTP or HTTPS");
    }
    if (
      !Number.isInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > 2_147_483_647
    ) {
      throw new RangeError(
        "RPC timeout must be an integer from 1 to 2147483647 ms",
      );
    }
    this.#rpcUrl = url.href;
    this.#timeoutMs = timeoutMs;
  }

  /** Check the exact realm's package status on this client's RPC. */
  async isRealmLive(realmPath: string): Promise<boolean> {
    const payload = await this.#query("vm/qpkgmeta_json", realmPath);
    if (
      !isRecord(payload) ||
      payload.path !== realmPath ||
      typeof payload.status !== "string"
    ) {
      throw new OnyxError(
        "invalid-response",
        "Invalid package status response",
      );
    }
    return payload.status === "live";
  }

  /** Discover public function signatures for a realm. */
  async qfuncs(realmPath: string): Promise<readonly FunctionSignature[]> {
    const payload = await this.#query("vm/qfuncs", realmPath);
    if (!Array.isArray(payload)) {
      throw new OnyxError(
        "invalid-response",
        "Expected a qfuncs signature array",
      );
    }
    return payload.map((entry: unknown) => {
      if (
        !isRecord(entry) ||
        typeof entry.FuncName !== "string" ||
        !entry.FuncName
      ) {
        throw new OnyxError("invalid-response", "Invalid qfuncs function name");
      }
      return {
        name: entry.FuncName,
        params: decodeFields(entry.Params, "Params"),
        results: decodeFields(entry.Results, "Results"),
      };
    });
  }

  /** Resolve the schema of a public function's single, locally declared struct result. */
  async discoverNamedResult(
    realmPath: string,
    functionName: string,
  ): Promise<NamedResultSchema> {
    const signature = selectSignature(
      functionName,
      await this.qfuncs(realmPath),
    );
    return resolveNamedResult(realmPath, signature, (path, input) =>
      this.#query(path, input),
    );
  }

  /** Discover a scalar result or resolve the named struct schema for a callable read. */
  async discoverResult(
    realmPath: string,
    functionName: string,
  ): Promise<ResultSchema> {
    const signature = selectSignature(
      functionName,
      await this.qfuncs(realmPath),
    );
    if (signature.results.length !== 1) {
      throw new OnyxError(
        "unsupported-type",
        functionName +
          " has " +
          signature.results.length +
          " results; client generation requires exactly one",
      );
    }
    const type = signature.results[0].type;
    if (type === "string" || type === "int64")
      return { realmPath, signature, scalarType: type };
    try {
      return await resolveNamedResult(realmPath, signature, (path, input) =>
        this.#query(path, input),
      );
    } catch (error) {
      if (
        error instanceof OnyxError &&
        (error.kind === "unsupported-type" || error.kind === "unresolved-type")
      ) {
        throw new OnyxError(
          "unsupported-type",
          "Cannot generate " +
            functionName +
            " with result " +
            JSON.stringify(type) +
            "; expected string, int64, or a locally declared struct. " +
            error.message,
          { cause: error },
        );
      }
      throw error;
    }
  }

  /** Evaluate a fully qualified Gno expression and decode its scalar results in order. */
  async qeval(expression: string): Promise<readonly Scalar[]> {
    const payload = await this.#query("vm/qeval_json", expression);
    if (!isRecord(payload) || !Array.isArray(payload.results)) {
      throw new OnyxError(
        "invalid-response",
        "Expected a qeval_json results array",
      );
    }
    return payload.results.map(decodeScalar);
  }

  /** Decode and verify the single scalar result promised by a discovered signature. */
  qevalScalar(expression: string, type: "string"): Promise<string>;
  qevalScalar(expression: string, type: "int64"): Promise<bigint>;
  async qevalScalar(
    expression: string,
    type: ScalarResultType,
  ): Promise<Scalar> {
    if (type !== "string" && type !== "int64") {
      throw new OnyxError(
        "unsupported-type",
        "Unsupported scalar result type " + type,
      );
    }
    const values = await this.qeval(expression);
    const expected = type === "int64" ? "bigint" : "string";
    if (values.length !== 1 || typeof values[0] !== expected) {
      throw new OnyxError(
        "malformed-value",
        "Expected exactly one " + type + " result",
      );
    }
    return values[0];
  }

  /** Read a named result within one observed application commit. */
  async qevalStructured(
    expression: string,
    schema: NamedResultSchema,
  ): Promise<StructuredRead> {
    const controller = new AbortController();
    const budgetError = new OnyxError(
      "timeout",
      "Structured read exceeded its 45-second time budget",
    );
    const deadline = performance.now() + structuredReadBudgetMs;
    const timer = setTimeout(
      () => controller.abort(budgetError),
      structuredReadBudgetMs,
    );
    let lastUnstableHeight: OnyxError | undefined;
    try {
      for (let attempt = 1; ; attempt++) {
        if (performance.now() >= deadline) throw budgetError;
        try {
          const result = await this.#structuredAttempt(
            expression,
            schema,
            controller.signal,
          );
          if (performance.now() >= deadline) throw budgetError;
          return result;
        } catch (error) {
          if (
            !(error instanceof OnyxError) ||
            error.kind !== "unstable-height"
          ) {
            throw error;
          }
          lastUnstableHeight = error;
          if (attempt === structuredReadAttempts) throw error;
        }
      }
    } catch (error) {
      if (error === budgetError && lastUnstableHeight) throw lastUnstableHeight;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async #structuredAttempt(
    expression: string,
    schema: NamedResultSchema,
    signal: AbortSignal,
  ): Promise<StructuredRead> {
    // Onyx may serve current VM state for an older requested height.
    const before = await this.#committedState(signal);
    const payload = await this.#query(
      "vm/qeval_json",
      expression,
      before.height,
      signal,
    );
    const traversal = new AbortController();
    const traversalSignal = AbortSignal.any([signal, traversal.signal]);
    let value: StructuredRead["value"];
    try {
      value = await decodeStructured(payload, schema, (id) =>
        this.#query("vm/qobject_json", id, before.height, traversalSignal),
      );
    } finally {
      // A failed branch may leave sibling lookups outstanding.
      traversal.abort();
    }
    const after = await this.#committedState(signal);
    if (before.height !== after.height || before.hash !== after.hash) {
      throw new OnyxError(
        "unstable-height",
        "Application commit changed during structured read",
      );
    }
    return { height: BigInt(before.height), value };
  }

  async #committedState(
    signal: AbortSignal,
  ): Promise<{ height: string; hash: string }> {
    const { response } = await this.#request(
      "abci_info",
      "abci_info",
      {},
      signal,
    );
    const { LastBlockHeight: height, LastBlockAppHash: hash } = response;
    if (
      typeof height !== "string" ||
      !/^[1-9]\d{0,18}$/.test(height) ||
      BigInt(height) > 9223372036854775807n ||
      typeof hash !== "string" ||
      !hash
    ) {
      throw new OnyxError(
        "invalid-response",
        "Missing or invalid ABCI committed height or app hash",
      );
    }
    return { height, hash };
  }

  async #query(
    path:
      | "vm/qfuncs"
      | "vm/qeval_json"
      | "vm/qdoc"
      | "vm/qpkgmeta_json"
      | "vm/qtype_json"
      | "vm/qobject_json",
    input: string,
    height?: string,
    signal?: AbortSignal,
  ): Promise<unknown> {
    let binaryInput = "";
    for (const byte of new TextEncoder().encode(input)) {
      binaryInput += String.fromCharCode(byte);
    }
    const params: Record<string, string> = { path, data: btoa(binaryInput) };
    if (height !== undefined) params.height = height;
    const { response, abci } = await this.#request(
      "abci_query",
      path,
      params,
      signal,
    );
    // A zero height is unreported. The surrounding app commit checks establish consistency.
    if (
      height !== undefined &&
      response.Height !== height &&
      response.Height !== "0"
    ) {
      throw new OnyxError(
        "invalid-response",
        path + ": response height does not match requested height " + height,
      );
    }
    if (typeof abci.Data !== "string" || !abci.Data) {
      throw new OnyxError("invalid-response", "Missing ABCI Data payload");
    }

    let payloadText: string;
    try {
      payloadText = new TextDecoder("utf-8", { fatal: true }).decode(
        decodeBase64(abci.Data),
      );
    } catch (cause) {
      throw new OnyxError(
        "invalid-response",
        "Invalid ABCI base64 or UTF-8 payload",
        { cause },
      );
    }
    return parseJson(payloadText, path);
  }

  async #request(
    method: "abci_query" | "abci_info",
    path: string,
    params: Record<string, string>,
    budget?: AbortSignal,
  ) {
    const id = "typeglass";
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params,
    });

    const requestTimeout = AbortSignal.timeout(this.#timeoutMs);
    const signal = budget
      ? AbortSignal.any([budget, requestTimeout])
      : requestTimeout;
    budget?.throwIfAborted();
    let responseText: string;
    try {
      const response = await fetch(this.#rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal,
      });
      if (!response.ok) {
        throw new OnyxError("http", `${path}: HTTP ${response.status}`);
      }
      responseText = await response.text();
      budget?.throwIfAborted();
    } catch (cause) {
      if (cause instanceof OnyxError) throw cause;
      if (budget?.aborted && signal.reason === budget.reason)
        throw budget.reason;
      if (signal.aborted) {
        throw new OnyxError(
          "timeout",
          `${path}: request timed out after ${this.#timeoutMs} ms`,
          {
            cause,
          },
        );
      }
      throw new OnyxError(
        "network",
        `${path}: could not receive the RPC response`,
        { cause },
      );
    }

    const envelope = parseJson(responseText, "JSON-RPC response");
    if (
      !isRecord(envelope) ||
      envelope.jsonrpc !== "2.0" ||
      envelope.id !== id
    ) {
      throw new OnyxError(
        "invalid-response",
        "Invalid JSON-RPC version or response ID",
      );
    }
    if ("error" in envelope) {
      const error = envelope.error;
      if (
        "result" in envelope ||
        !isRecord(error) ||
        !Number.isInteger(error.code) ||
        typeof error.message !== "string"
      ) {
        throw new OnyxError(
          "invalid-response",
          "Invalid JSON-RPC error envelope",
        );
      }
      throw new OnyxError("json-rpc", `${path}: ${error.message}`, {
        cause: error,
      });
    }

    const result = envelope.result;
    const response = isRecord(result) ? result.response : undefined;
    if (!isRecord(response)) {
      throw new OnyxError("invalid-response", "Missing ABCI response");
    }
    const abci = response.ResponseBase;
    if (!isRecord(abci) || !("Error" in abci)) {
      throw new OnyxError(
        "invalid-response",
        "Missing ABCI ResponseBase or Error field",
      );
    }
    if (abci.Error !== null) {
      throw new OnyxError("abci", `${path}: ABCI query failed`, {
        cause: abci,
      });
    }
    return { response, abci };
  }
}

function parseJson(text: string, source: string): unknown {
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new OnyxError("invalid-response", `Invalid JSON in ${source}`, {
      cause,
    });
  }
}

function decodeFields(
  fields: unknown,
  label: "Params" | "Results",
): SignatureField[] {
  if (fields === null) return [];
  if (!Array.isArray(fields)) {
    throw new OnyxError("invalid-response", `Invalid qfuncs ${label} list`);
  }
  return fields.map((field: unknown) => {
    if (
      !isRecord(field) ||
      typeof field.Name !== "string" ||
      typeof field.Type !== "string"
    ) {
      throw new OnyxError("invalid-response", `Invalid qfuncs ${label} field`);
    }
    return { name: field.Name, type: field.Type };
  });
}

function decodeScalar(entry: unknown, index: number): Scalar {
  if (
    !isRecord(entry) ||
    !isRecord(entry.T) ||
    typeof entry.T["@type"] !== "string"
  ) {
    throw new OnyxError(
      "malformed-value",
      `Result ${index} is missing a Gno type tag`,
    );
  }
  const tag = entry.T["@type"];
  if (tag !== "/gno.PrimitiveType") {
    throw new OnyxError(
      "unsupported-value",
      `Result ${index} has unsupported Gno type ${tag}`,
    );
  }
  switch (entry.T.value) {
    case "16":
      return readInlineString(entry.V, "Result " + index);
    case "1024":
      return readInt64(entry, "Result " + index);
    default:
      if (typeof entry.T.value !== "string" || !/^\d+$/.test(entry.T.value)) {
        throw new OnyxError(
          "malformed-value",
          `Result ${index} has an invalid primitive kind`,
        );
      }
      throw new OnyxError(
        "unsupported-value",
        `Result ${index} has unsupported primitive kind ${entry.T.value}`,
      );
  }
}
