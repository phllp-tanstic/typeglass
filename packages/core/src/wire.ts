import { OnyxError } from "./errors.js";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  if (btoa(binary) !== value)
    throw new Error("Expected standard padded base64");
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function readInt64(value: unknown, path: string): bigint {
  let bytes: Uint8Array;
  try {
    if (typeof value !== "string") throw new Error("Expected a base64 string");
    bytes = decodeBase64(value);
  } catch (cause) {
    throw new OnyxError("malformed-value", path + " has invalid int64 base64", {
      cause,
    });
  }
  if (bytes.byteLength !== 8) {
    throw new OnyxError(
      "malformed-value",
      path + " int64 payload must be eight bytes",
    );
  }
  return new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  ).getBigInt64(0, true);
}

export function readInlineString(value: unknown, path: string): string {
  if (
    !isRecord(value) ||
    value["@type"] !== "/gno.StringValue" ||
    typeof value.value !== "string"
  ) {
    throw new OnyxError(
      "malformed-value",
      path + " has an invalid inline string",
    );
  }
  return value.value;
}
