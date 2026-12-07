import { OnyxError } from "./errors.js";
import { resolveNamedResult, type NamedResultSchema } from "./named-types.js";

export { OnyxError, type OnyxErrorKind } from "./errors.js";
export {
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
    const signatures = await this.qfuncs(realmPath);
    return resolveNamedResult(
      realmPath,
      functionName,
      signatures,
      (path, input) => this.#query(path, input),
    );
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

  async #query(
    path: "vm/qfuncs" | "vm/qeval_json" | "vm/qdoc" | "vm/qtype_json",
    input: string,
  ): Promise<unknown> {
    const id = "typeglass";
    let binaryInput = "";
    for (const byte of new TextEncoder().encode(input)) {
      binaryInput += String.fromCharCode(byte);
    }
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "abci_query",
      params: { path, data: btoa(binaryInput) },
    });

    const signal = AbortSignal.timeout(this.#timeoutMs);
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
    } catch (cause) {
      if (cause instanceof OnyxError) throw cause;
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
    const abci = isRecord(response) ? response.ResponseBase : undefined;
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
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  if (btoa(binary) !== value)
    throw new Error("Expected standard padded base64");
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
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
    case "16": {
      const value = entry.V;
      if (
        !isRecord(value) ||
        value["@type"] !== "/gno.StringValue" ||
        typeof value.value !== "string"
      ) {
        throw new OnyxError(
          "malformed-value",
          `Result ${index} has an invalid inline string`,
        );
      }
      return value.value;
    }
    case "1024": {
      let bytes: Uint8Array;
      try {
        if (typeof entry.N !== "string")
          throw new Error("Expected a base64 string");
        bytes = decodeBase64(entry.N);
      } catch (cause) {
        throw new OnyxError(
          "malformed-value",
          `Result ${index} has invalid int64 base64`,
          { cause },
        );
      }
      if (bytes.byteLength !== 8) {
        throw new OnyxError(
          "malformed-value",
          `Result ${index} int64 payload must be eight bytes`,
        );
      }
      return new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
      ).getBigInt64(0, true);
    }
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
