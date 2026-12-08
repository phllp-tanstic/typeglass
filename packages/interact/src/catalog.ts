import { encodeStringArgument, type OnyxClient } from "@typeglass/core";

const namespace = "g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6";
export const catalog = `gno.land/r/${namespace}/catalog/v0`;
const registry = `gno.land/r/${namespace}/registry/v0`;
export const onyxRpc = "https://rpc.onyx.testnets.gno.land:443";

const realmPattern = /^gno\.land\/r(?:\/[a-z][a-z0-9]*(?:[_-][a-z0-9]+)*){2,}$/;
export function isRealmPath(value: string): boolean {
  return value.length <= 240 && realmPattern.test(value);
}

const addressPattern = /^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$/;

type Reader = Pick<OnyxClient, "qevalScalar" | "isRealmLive">;

export interface CatalogEntry {
  realm: string;
  description: string;
}

export interface CatalogPage {
  entries: CatalogEntry[];
  next: string | null;
}

export interface Manifest extends CatalogEntry {
  publisher: string;
  units: { target: string; unit: string }[];
  riskFlags: string[];
  suggestedWidgets: { target: string; widget: string }[];
  descriptions: { target: string; description: string }[];
  functionRiskFlags: { target: string; flags: string[] }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEntry(value: unknown): value is CatalogEntry {
  return (
    isRecord(value) &&
    typeof value.realm === "string" &&
    isRealmPath(value.realm) &&
    typeof value.description === "string"
  );
}

function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function isTargetList<Key extends string>(
  value: unknown,
  key: Key,
): value is ({ target: string } & Record<Key, string>)[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item: unknown) =>
        isRecord(item) &&
        typeof item.target === "string" &&
        typeof item[key] === "string",
    )
  );
}

function readEnvelope(text: string): { data: unknown; next: string | null } {
  const value: unknown = JSON.parse(text);
  if (
    !isRecord(value) ||
    value.v !== 1 ||
    !Object.hasOwn(value, "data") ||
    (value.next !== null &&
      (typeof value.next !== "string" || value.next.length === 0))
  ) {
    throw new Error("Invalid version 1 response.");
  }
  return { data: value.data, next: value.next };
}

export async function readPage(
  client: Reader,
  cursor: string | null,
): Promise<CatalogPage> {
  const query = new URLSearchParams({ limit: "1" });
  if (cursor !== null) query.set("cursor", cursor);
  const page = await client.qevalScalar(
    `${catalog}.Render(${encodeStringArgument(`api/entries?${query}`)})`,
    "string",
  );
  const { data, next } = readEnvelope(page);
  if (
    !Array.isArray(data) ||
    data.length > 1 ||
    !data.every(isEntry) ||
    (next !== null && (data.length === 0 || next === cursor))
  ) {
    throw new Error("Invalid catalog page.");
  }
  return { entries: data, next };
}

export async function readManifest(
  client: Reader,
  realm: string,
): Promise<Manifest | null> {
  const publisher = realm.split("/")[2] ?? "";
  if (!isRealmPath(realm)) throw new Error("Invalid realm path.");
  // Registry v0 serves address namespaces. Named namespaces still expose signatures.
  if (!addressPattern.test(publisher)) return null;
  if (!(await client.isRealmLive(realm)))
    throw new Error("This realm is not live on Onyx.");

  const { data, next } = readEnvelope(
    await client.qevalScalar(
      `${registry}.Lookup(${encodeStringArgument(realm)})`,
      "string",
    ),
  );
  if (next === null && data === null) return null;
  if (
    next !== null ||
    !isRecord(data) ||
    !isEntry(data) ||
    data.realm !== realm ||
    data.publisher !== publisher ||
    !isStringList(data.riskFlags) ||
    !isTargetList(data.units, "unit") ||
    !isTargetList(data.suggestedWidgets, "widget") ||
    !isTargetList(data.descriptions, "description") ||
    !Array.isArray(data.functionRiskFlags) ||
    !data.functionRiskFlags.every(
      (item: unknown) =>
        isRecord(item) &&
        typeof item.target === "string" &&
        isStringList(item.flags),
    )
  )
    throw new Error("Invalid registry manifest.");

  return {
    realm: data.realm,
    description: data.description,
    publisher,
    units: data.units,
    riskFlags: data.riskFlags,
    suggestedWidgets: data.suggestedWidgets,
    descriptions: data.descriptions,
    functionRiskFlags: data.functionRiskFlags,
  };
}
