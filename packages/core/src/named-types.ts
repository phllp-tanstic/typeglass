import { OnyxError } from "./errors.js";
import type { FunctionSignature } from "./index.js";

export interface SchemaField {
  readonly name: string;
  readonly type: TypeSchema;
}

export interface StructSchema {
  readonly kind: "struct";
  readonly fields: readonly SchemaField[];
}

export type TypeSchema =
  | StructSchema
  | { readonly kind: "primitive"; readonly code: string }
  | { readonly kind: "slice"; readonly element: TypeSchema }
  | { readonly kind: "named"; readonly typeId: string }
  | { readonly kind: "unsupported"; readonly tag: string }
  | {
      readonly kind: "builtin";
      readonly name: string;
      readonly base: TypeSchema;
    };

export interface NamedTypeSchema {
  readonly typeId: string;
  readonly packagePath: string;
  readonly name: string;
  readonly base: TypeSchema;
}

export interface NamedResultSchema {
  readonly signature: FunctionSignature;
  readonly rootTypeId: string;
  readonly types: readonly NamedTypeSchema[];
}

type MetadataQuery = (
  path: "vm/qdoc" | "vm/qtype_json",
  input: string,
) => Promise<unknown>;
type TypeIdentity = Omit<NamedTypeSchema, "base">;

const maxNamedTypes = 32;
const maxSchemaDepth = 32;
const maxSchemaNodes = 4096;
export const gnoIdentifier = /^[\p{L}_][\p{L}\p{Nd}_]*$/u;
export const packagePathPattern =
  /^(?:\.uverse|[a-zA-Z0-9_-]+(?:[./][a-zA-Z0-9_-]+)*)$/;

export function selectSignature(
  functionName: string,
  signatures: readonly FunctionSignature[],
): FunctionSignature {
  return requiredMatch(
    signatures.filter(({ name }) => name === functionName),
    "public signature for " + functionName,
  );
}

export async function resolveNamedResult(
  realmPath: string,
  signature: FunctionSignature,
  query: MetadataQuery,
): Promise<NamedResultSchema> {
  const functionName = signature.name;
  if (signature.results.length !== 1) {
    throw new OnyxError(
      "unsupported-type",
      "Named discovery requires a single function result",
    );
  }

  const doc = readRecord(await query("vm/qdoc", realmPath), "qdoc response");
  if (doc.package_path !== realmPath) {
    throw new OnyxError(
      "invalid-response",
      "qdoc package path does not match " + realmPath,
    );
  }
  const funcs = doc.funcs === null ? [] : readEntries(doc.funcs, "qdoc funcs");
  const declaration = requiredMatch(
    funcs.filter((fn) => {
      const name = readString(fn.name, "qdoc function name");
      if (typeof fn.type !== "string") invalid("qdoc function receiver");
      return name === functionName && fn.type === "";
    }),
    "package function declaration for " + functionName,
  );
  const params = readDocFields(declaration.params, "qdoc params");
  const results = readDocFields(declaration.results, "qdoc results");
  if (
    params.length !== signature.params.length ||
    results.length !== signature.results.length
  ) {
    throw new OnyxError(
      "invalid-response",
      "qdoc and qfuncs disagree on the arity of " + functionName,
    );
  }

  const resultName = results[0];
  const declarations =
    doc.types === null ? [] : readEntries(doc.types, "qdoc types");
  const localType = requiredMatch(
    declarations.filter(
      (entry) => readString(entry.name, "qdoc type name") === resultName,
    ),
    "local type declaration for " + resultName,
  );
  const kind = readString(localType.kind, "qdoc type kind");
  if (typeof localType.alias !== "boolean") invalid("qdoc type alias flag");
  if (kind !== "struct" || localType.alias) {
    throw new OnyxError(
      "unsupported-type",
      resultName + " must be a defined struct",
    );
  }

  const root = readIdentity(realmPath, resultName);
  const pending = new Map<string, TypeIdentity>([[root.typeId, root]]);
  const types: NamedTypeSchema[] = [];
  let nodes = 0;

  function namedReference(identity: TypeIdentity): TypeSchema {
    if (!pending.has(identity.typeId)) {
      if (pending.size >= maxNamedTypes) {
        throw new OnyxError(
          "schema-limit",
          "Named schema exceeds " + maxNamedTypes + " type lookups",
        );
      }
      pending.set(identity.typeId, identity);
    }
    return { kind: "named", typeId: identity.typeId };
  }

  function readType(value: unknown, depth = 0): TypeSchema {
    if (depth > maxSchemaDepth || ++nodes > maxSchemaNodes) {
      throw new OnyxError(
        "schema-limit",
        "Named schema exceeds the type depth or node limit",
      );
    }
    const type = readRecord(value, "qtype_json type descriptor");
    const tag = readString(type["@type"], "qtype_json type tag");
    switch (tag) {
      case "/gno.PrimitiveType": {
        const code = readString(type.value, "qtype_json primitive kind");
        if (!/^\d+$/.test(code)) invalid("qtype_json primitive kind");
        return { kind: "primitive", code };
      }
      case "/gno.SliceType":
        return { kind: "slice", element: readType(type.Elt, depth + 1) };
      case "/gno.StructType": {
        if (
          Array.isArray(type.Fields) &&
          type.Fields.length > maxSchemaNodes - nodes
        ) {
          throw new OnyxError(
            "schema-limit",
            "Named schema exceeds the type node limit",
          );
        }
        const fields =
          type.Fields === null
            ? []
            : readEntries(type.Fields, "qtype_json struct fields");
        return {
          kind: "struct",
          fields: fields.map((field) => {
            const name = readString(field.Name, "qtype_json field name");
            if (!gnoIdentifier.test(name)) invalid("qtype_json field name");
            return { name, type: readType(field.Type, depth + 1) };
          }),
        };
      }
      case "/gno.DeclaredType": {
        const identity = readIdentity(type.PkgPath, type.Name);
        if (identity.packagePath === ".uverse") {
          return {
            kind: "builtin",
            name: identity.name,
            base: readType(type.Base, depth + 1),
          };
        }
        return namedReference(identity);
      }
      case "/gno.RefType": {
        const id = readString(type.ID, "qtype_json reference ID");
        const dot = id.lastIndexOf(".");
        if (dot < 1) invalid("qtype_json reference ID");
        return namedReference(
          readIdentity(id.slice(0, dot), id.slice(dot + 1)),
        );
      }
      default:
        if (!tag.startsWith("/gno.")) invalid("qtype_json type tag");
        return { kind: "unsupported", tag };
    }
  }

  // Map iteration includes newly queued references and visits each identity once.
  for (const identity of pending.values()) {
    const { typeId, packagePath, name } = identity;
    let payload: unknown;
    try {
      payload = await query("vm/qtype_json", typeId);
    } catch (error) {
      if (error instanceof OnyxError && error.kind === "abci") {
        throw new OnyxError(
          "abci",
          "vm/qtype_json: ABCI query failed for " + typeId,
          {
            cause: error.cause,
          },
        );
      }
      throw error;
    }
    const reply = readRecord(payload, "qtype_json response");
    const type = readRecord(reply.type, "qtype_json declared type");
    if (
      reply.typeid !== typeId ||
      type["@type"] !== "/gno.DeclaredType" ||
      type.PkgPath !== packagePath ||
      type.Name !== name
    ) {
      throw new OnyxError(
        "invalid-response",
        "qtype_json identity does not match " + typeId,
      );
    }
    const base = readType(type.Base);
    if (typeId === root.typeId && base.kind !== "struct") {
      throw new OnyxError(
        "invalid-response",
        "qdoc and qtype_json disagree on the kind of " + typeId,
      );
    }
    types.push({ ...identity, base });
  }
  return { signature, rootTypeId: root.typeId, types };
}

function readIdentity(owner: unknown, label: unknown): TypeIdentity {
  const packagePath = readString(owner, "declared package path");
  const name = readString(label, "declared type name");
  if (!packagePathPattern.test(packagePath) || !gnoIdentifier.test(name)) {
    invalid("declared type identity");
  }
  return { typeId: packagePath + "." + name, packagePath, name };
}

function readDocFields(value: unknown, context: string): string[] {
  if (value === null) return [];
  return readEntries(value, context).map((entry) =>
    readString(entry.type, context + " type"),
  );
}

function requiredMatch<T>(matches: readonly T[], description: string): T {
  if (matches.length === 0) {
    throw new OnyxError("unresolved-type", "Missing " + description);
  }
  if (matches.length > 1) {
    throw new OnyxError("invalid-response", "Ambiguous " + description);
  }
  return matches[0];
}

function readEntries(
  value: unknown,
  context: string,
): Record<string, unknown>[] {
  if (!Array.isArray(value)) invalid(context);
  return value.map((entry: unknown) => readRecord(entry, context + " entry"));
}

function readRecord(value: unknown, context: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    invalid(context);
  return value as Record<string, unknown>;
}

function readString(value: unknown, context: string): string {
  if (typeof value !== "string" || !value) invalid(context);
  return value;
}

function invalid(context: string): never {
  throw new OnyxError("invalid-response", "Invalid " + context);
}
