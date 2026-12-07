export type OnyxErrorKind =
  | "timeout"
  | "network"
  | "http"
  | "json-rpc"
  | "abci"
  | "invalid-response"
  | "malformed-value"
  | "unsupported-value"
  | "unstable-height"
  | "value-limit"
  | "unresolved-type"
  | "unsupported-type"
  | "schema-limit";

export class OnyxError extends Error {
  constructor(
    readonly kind: OnyxErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "OnyxError";
  }
}
