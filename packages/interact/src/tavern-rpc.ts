import { OnyxClient, OnyxError } from "@typeglass/core";

const cumuloRpc = "https://gno.rpc.testnet.cumulo.me/";
const gatewayStatuses = new Set([502, 503, 504]);

export type TavernRead = <T>(
  operation: (client: OnyxClient) => Promise<T>,
) => Promise<T>;

export class TavernRpcUnavailable extends Error {
  constructor(primaryError: unknown, fallbackError: unknown) {
    super("Both Onyx RPC endpoints are unavailable.", {
      cause: new AggregateError([primaryError, fallbackError]),
    });
    this.name = "TavernRpcUnavailable";
  }
}

function canFailOver(error: unknown): boolean {
  return (
    error instanceof OnyxError &&
    (error.kind === "network" ||
      error.kind === "timeout" ||
      (error.kind === "http" &&
        error.httpStatus !== undefined &&
        gatewayStatuses.has(error.httpStatus)))
  );
}

export function createTavernReader(primary: OnyxClient): TavernRead {
  const fallback = new OnyxClient(cumuloRpc);
  return async (operation) => {
    try {
      return await operation(primary);
    } catch (primaryError: unknown) {
      if (!canFailOver(primaryError)) throw primaryError;
      try {
        // Invoke the full operation again. A structured read opens a new commit
        // check and fetches all objects from this client.
        return await operation(fallback);
      } catch (fallbackError: unknown) {
        if (!canFailOver(fallbackError)) throw fallbackError;
        throw new TavernRpcUnavailable(primaryError, fallbackError);
      }
    }
  };
}
