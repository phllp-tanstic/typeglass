import { OnyxError } from "./errors.js";
import type { NamedResultSchema, TypeSchema } from "./named-types.js";
import { isRecord, readInlineString, readInt64 } from "./wire.js";

export type StructuredValue =
  | string
  | bigint
  | boolean
  | StructuredValue[]
  | { [field: string]: StructuredValue };

export interface StructuredRead {
  readonly height: bigint;
  readonly value: StructuredValue;
}

const maxObjects = 64;
const maxValues = 4096;
const maxDepth = 32;
const concurrentLookups = 4;

/** Encode a signed Gno int64 literal without passing through a JavaScript number. */
export function encodeInt64Argument(value: bigint): string {
  if (typeof value !== "bigint")
    throw new TypeError("Gno int64 arguments must be bigint");
  if (value < -9223372036854775808n || value > 9223372036854775807n) {
    throw new RangeError(
      "Gno int64 argument is outside the signed 64-bit range",
    );
  }
  return "int64(" + value.toString() + ")";
}

export async function decodeStructured(
  payload: unknown,
  schema: NamedResultSchema,
  load: (id: string) => Promise<unknown>,
): Promise<StructuredValue> {
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.results) ||
    payload.results.length !== 1
  ) {
    throw new OnyxError(
      "invalid-response",
      "Expected exactly one structured qeval_json result",
    );
  }
  const types = new Map(schema.types.map(({ typeId, base }) => [typeId, base]));
  const objects = new Map<string, Promise<Record<string, unknown>>>();
  const waiting: Array<() => void> = [];
  let inFlight = 0;
  let values = 0;

  return decode(
    payload.results[0],
    { kind: "named", typeId: schema.rootTypeId },
    "result",
    0,
    [],
  );

  async function decode(
    value: unknown,
    type: TypeSchema,
    path: string,
    depth: number,
    ancestors: readonly string[],
  ) {
    if (++values > maxValues) limit(path, "decoded value count");
    if (!isRecord(value)) malformed(path, "expected a typed value");
    verifyType(value.T, type, path, depth);
    return read(value, type, path, depth, ancestors);
  }

  async function read(
    node: Record<string, unknown>,
    type: TypeSchema,
    path: string,
    depth: number,
    ancestors: readonly string[],
  ): Promise<StructuredValue> {
    if (depth > maxDepth) limit(path, "value depth");
    switch (type.kind) {
      case "named": {
        const base = types.get(type.typeId);
        if (!base)
          throw new OnyxError("unresolved-type", path + ": " + type.typeId);
        return read(node, base, path, depth + 1, ancestors);
      }
      case "builtin":
        return read(node, type.base, path, depth + 1, ancestors);
      case "primitive": {
        if (type.code === "16") {
          if (node.N !== undefined)
            malformed(path, "unexpected numeric payload for string");
          return readInlineString(node.V, path);
        }
        if (type.code !== "4" && type.code !== "1024") {
          throw new OnyxError(
            "unsupported-value",
            path + ": Gno primitive kind " + type.code,
          );
        }
        if (node.V != null)
          malformed(path, "unexpected inline payload for numeric value");
        // Amino elides the zero-filled numeric field in persisted objects.
        const value = node.N === undefined ? 0n : readInt64(node.N, path);
        if (type.code === "1024") return value;
        if (value !== 0n && value !== 1n)
          malformed(path, "invalid boolean payload");
        return value === 1n;
      }
      case "struct":
        return withObject(
          node.V,
          "/gno.StructValue",
          path,
          ancestors,
          async (object, next) => {
            const fields = object.Fields;
            if (
              !Array.isArray(fields) ||
              fields.length !== type.fields.length
            ) {
              malformed(path, "struct field count differs from the schema");
            }
            const names = new Set<string>();
            for (const field of type.fields) {
              if (names.has(field.name))
                malformed(path, "duplicate struct field " + field.name);
              names.add(field.name);
            }
            const entries = await Promise.all(
              type.fields.map(
                async (field, index) =>
                  [
                    field.name,
                    await decode(
                      fields[index],
                      field.type,
                      path + "." + field.name,
                      depth + 1,
                      next,
                    ),
                  ] as const,
              ),
            );
            return Object.fromEntries(entries);
          },
        );
      case "slice": {
        const slice = node.V;
        if (!isRecord(slice) || slice["@type"] !== "/gno.SliceValue") {
          malformed(path, "expected a Gno slice value");
        }
        const offset = sliceIndex(slice.Offset, path);
        const length = sliceIndex(slice.Length, path);
        const capacity = sliceIndex(slice.Maxcap, path);
        if (length > capacity)
          malformed(path, "slice length exceeds its capacity");
        if (length > maxValues - values) limit(path, "decoded value count");
        return withObject(
          slice.Base,
          "/gno.ArrayValue",
          path,
          ancestors,
          async (backing, next) => {
            const list = backing.List;
            if (!Array.isArray(list) || capacity > list.length - offset) {
              malformed(path, "slice bounds exceed its backing array");
            }
            return Promise.all(
              Array.from({ length }, (_, i) =>
                decode(
                  list[offset + i],
                  type.element,
                  path + "[" + i + "]",
                  depth + 1,
                  next,
                ),
              ),
            );
          },
        );
      }
      case "unsupported":
        throw new OnyxError("unsupported-value", path + ": " + type.tag);
    }
  }

  async function withObject(
    reference: unknown,
    tag: string,
    path: string,
    ancestors: readonly string[],
    use: (
      object: Record<string, unknown>,
      next: readonly string[],
    ) => Promise<StructuredValue>,
  ) {
    if (
      !isRecord(reference) ||
      reference["@type"] !== "/gno.RefValue" ||
      typeof reference.ObjectID !== "string" ||
      !/^[0-9a-f]{40}:(?:0|[1-9]\d{0,19})$/.test(reference.ObjectID) ||
      typeof reference.Hash !== "string" ||
      !/^[0-9a-f]{40}$/.test(reference.Hash)
    ) {
      malformed(path, "malformed object reference");
    }
    const id = reference.ObjectID;
    if (ancestors.includes(id)) malformed(path, "cyclic object reference");
    let pending = objects.get(id);
    if (!pending) {
      if (objects.size >= maxObjects) limit(path, "object lookup count");
      pending = lookup(id, path);
      objects.set(id, pending);
    }
    const object = await pending;
    const info = object.ObjectInfo;
    if (
      object["@type"] !== tag ||
      !isRecord(info) ||
      info.ID !== id ||
      info.Hash !== reference.Hash
    ) {
      malformed(path, "object kind, ID or hash does not match its reference");
    }
    return use(object, [...ancestors, id]);
  }

  async function lookup(
    id: string,
    path: string,
  ): Promise<Record<string, unknown>> {
    if (inFlight === concurrentLookups) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      inFlight++;
    }
    try {
      const payload = await load(id);
      if (
        !isRecord(payload) ||
        payload.objectid !== id ||
        !isRecord(payload.value)
      ) {
        malformed(
          path,
          "object response ID or payload does not match its reference",
        );
      }
      return payload.value;
    } finally {
      // Hand the slot directly to the next waiter.
      const next = waiting.shift();
      if (next) next();
      else inFlight--;
    }
  }
}

function verifyType(
  wire: unknown,
  type: TypeSchema,
  path: string,
  depth: number,
): void {
  if (depth > maxDepth) limit(path, "type depth");
  if (type.kind === "unsupported") {
    throw new OnyxError("unsupported-value", path + ": " + type.tag);
  }
  if (!isRecord(wire)) malformed(path, "missing Gno type descriptor");
  const tag = wire["@type"];
  switch (type.kind) {
    case "primitive":
      if (tag === "/gno.PrimitiveType" && wire.value === type.code) return;
      break;
    case "named":
      if (tag === "/gno.RefType" && wire.ID === type.typeId) return;
      break;
    case "builtin":
      if (tag === "/gno.RefType" && wire.ID === ".uverse." + type.name) return;
      break;
    case "slice":
      if (
        tag === "/gno.SliceType" &&
        (wire.Vrd === false || wire.Vrd === undefined)
      ) {
        verifyType(wire.Elt, type.element, path + "[]", depth + 1);
        return;
      }
      break;
    case "struct":
      if (
        tag === "/gno.StructType" &&
        Array.isArray(wire.Fields) &&
        wire.Fields.length === type.fields.length
      ) {
        for (const [i, field] of type.fields.entries()) {
          const entry = wire.Fields[i];
          if (!isRecord(entry) || entry.Name !== field.name)
            malformed(path, "struct type field differs from schema");
          verifyType(
            entry.Type,
            field.type,
            path + "." + field.name,
            depth + 1,
          );
        }
        return;
      }
      break;
  }
  malformed(path, "Gno type does not match the schema");
}

function sliceIndex(value: unknown, path: string): number {
  if (
    typeof value !== "string" ||
    !/^(?:0|[1-9]\d{0,15})$/.test(value) ||
    !Number.isSafeInteger(Number(value))
  ) {
    malformed(path, "invalid slice offset, length or capacity");
  }
  return Number(value);
}

function malformed(path: string, reason: string): never {
  throw new OnyxError("malformed-value", path + ": " + reason);
}

function limit(path: string, reason: string): never {
  throw new OnyxError("value-limit", path + ": exceeded " + reason + " limit");
}
