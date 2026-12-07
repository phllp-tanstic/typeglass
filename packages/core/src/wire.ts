import { OnyxError } from "./errors.js";

/** Encode a Unicode string as one interpreted Gno string literal. */
export function encodeStringArgument(value: string): string {
  if (typeof value !== "string" || !value.isWellFormed()) {
    throw new TypeError(
      "Gno string arguments must be well-formed Unicode strings",
    );
  }
  return JSON.stringify(value)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  if (btoa(binary) !== value)
    throw new Error("Expected standard padded base64");
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function readInt64(node: Record<string, unknown>, path: string): bigint {
  if (node.V != null) {
    throw new OnyxError(
      "malformed-value",
      path + ": unexpected inline payload for numeric value",
    );
  }
  // Gno's Amino encoder omits the all-zero [8]byte numeric field.
  if (!Object.hasOwn(node, "N")) return 0n;
  const value = node.N;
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
