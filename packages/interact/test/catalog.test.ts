import { expect, test, vi } from "vitest";
import { catalog, readManifest, readPage } from "../src/catalog.js";

const publisher = catalog.split("/")[2];

function reply(data: unknown, next: string | null = null): string {
  return JSON.stringify({ v: 1, data, next });
}

const entry = { realm: catalog, description: "Catalog" };
const manifest = {
  ...entry,
  publisher,
  units: [],
  riskFlags: ["mutates-state"],
  suggestedWidgets: [{ target: "AddEntry.description", widget: "text" }],
  descriptions: [{ target: "Count", description: "Return the entry count." }],
  functionRiskFlags: [{ target: "AddEntry", flags: ["admin-only"] }],
};

test("passes the opaque cursor as a single URL query value", async () => {
  const qevalScalar = vi.fn().mockResolvedValue(reply([entry]));
  const reader = { qevalScalar, isRealmLive: vi.fn() };
  await expect(readPage(reader, "v1.a&b")).resolves.toEqual({
    entries: [entry],
    next: null,
  });
  expect(qevalScalar).toHaveBeenCalledWith(
    `${catalog}.Render("api/entries?limit=1&cursor=v1.a%26b")`,
    "string",
  );
});

test("withholds a manifest when its target is inactive or its publisher differs", async () => {
  const qevalScalar = vi
    .fn()
    .mockResolvedValue(reply({ ...manifest, publisher: "other" }));
  const reader = { qevalScalar, isRealmLive: vi.fn().mockResolvedValue(false) };
  await expect(readManifest(reader, catalog)).rejects.toThrow("not live");
  expect(qevalScalar).not.toHaveBeenCalled();

  reader.isRealmLive.mockResolvedValue(true);
  await expect(readManifest(reader, catalog)).rejects.toThrow(
    "Invalid registry manifest",
  );
  expect(reader.isRealmLive).toHaveBeenCalledWith(catalog);
});

test("accepts the owner manifest and skips registry queries for named namespaces", async () => {
  const qevalScalar = vi.fn().mockResolvedValue(reply(manifest));
  const reader = { qevalScalar, isRealmLive: vi.fn().mockResolvedValue(true) };
  await expect(readManifest(reader, catalog)).resolves.toEqual(manifest);
  await expect(
    readManifest(reader, "gno.land/r/gnoland/wugnot"),
  ).resolves.toBeNull();
  expect(qevalScalar).toHaveBeenCalledTimes(1);
});
