export type OnyxErrorKind =
  | "timeout"
  | "network"
  | "http"
  | "json-rpc"
  | "abci"
  | "invalid-response"
  | "malformed-value"
  | "unsupported-value"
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
