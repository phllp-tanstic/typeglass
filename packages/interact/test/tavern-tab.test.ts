// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  OnyxError,
  type NamedResultSchema,
  type StructuredRead,
} from "@typeglass/core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const realm = "gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab";
const schema: NamedResultSchema = {
  signature: {
    name: "GetTab",
    params: [{ name: "tabID", type: "int64" }],
    results: [{ name: "", type: "struct{ID int64; Members []Member}" }],
  },
  rootTypeId: `${realm}.Tab`,
  types: [
    {
      typeId: `${realm}.Tab`,
      name: "Tab",
      packagePath: realm,
      base: {
        kind: "struct",
        fields: [
          { name: "ID", type: { kind: "primitive", code: "1024" } },
          {
            name: "Members",
            type: {
              kind: "slice",
              element: { kind: "named", typeId: `${realm}.Member` },
            },
          },
        ],
      },
    },
    {
      typeId: `${realm}.Member`,
      name: "Member",
      packagePath: realm,
      base: {
        kind: "struct",
        fields: [{ name: "Name", type: { kind: "primitive", code: "16" } }],
      },
    },
  ],
};

const rpc = vi.hoisted(() => ({
  qfuncs: vi.fn(),
  discoverNamedResult: vi.fn(),
  qevalStructured: vi.fn(),
  qevalScalar: vi.fn(),
  isRealmLive: vi.fn(),
}));
const fallback = vi.hoisted(() => ({
  qfuncs: vi.fn(),
  discoverNamedResult: vi.fn(),
  qevalStructured: vi.fn(),
}));

vi.mock("@typeglass/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@typeglass/core")>()),
  OnyxClient: class {
    qevalScalar = rpc.qevalScalar;
    isRealmLive = rpc.isRealmLive;

    constructor(url: string) {
      const endpoint =
        url === "https://gno.rpc.testnet.cumulo.me/" ? fallback : rpc;
      this.qfuncs = endpoint.qfuncs;
      this.discoverNamedResult = endpoint.discoverNamedResult;
      this.qevalStructured = endpoint.qevalStructured;
    }

    qfuncs: typeof rpc.qfuncs;
    discoverNamedResult: typeof rpc.discoverNamedResult;
    qevalStructured: typeof rpc.qevalStructured;
  },
}));

const html = readFileSync(
  resolve(import.meta.dirname, "../interact/index.html"),
  "utf8",
);
const writeText = vi.fn();

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  rpc.qfuncs.mockResolvedValue([schema.signature]);
  rpc.discoverNamedResult.mockResolvedValue(schema);
  fallback.qfuncs.mockResolvedValue([schema.signature]);
  fallback.discoverNamedResult.mockResolvedValue(schema);
  rpc.isRealmLive.mockResolvedValue(true);
  rpc.qevalScalar.mockImplementation((expression: string) =>
    Promise.resolve(
      expression.includes(".Lookup(")
        ? '{"v":1,"data":null,"next":null}'
        : '{"v":1,"data":[],"next":null}',
    ),
  );
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  writeText.mockResolvedValue(undefined);
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
  document.body.replaceChildren();
});

async function open(search = "?demo=tavern-tab"): Promise<void> {
  window.history.replaceState(null, "", "/interact/" + search);
  await import("../src/main.js");
  await vi.waitFor(() =>
    expect(document.querySelector("#functions li")).not.toBeNull(),
  );
}

test("only exposes Tavern Tab controls in the matching realm", async () => {
  await open("");
  expect(document.querySelector(".tavern-demo")).toBeNull();
  expect(rpc.discoverNamedResult).not.toHaveBeenCalled();
});

test("selects the realm without evaluating and copies the exact displayed generator output", async () => {
  await open();
  expect(document.querySelector("#realm-path")?.textContent).toBe(realm);
  expect(rpc.discoverNamedResult).toHaveBeenCalledExactlyOnceWith(
    realm,
    "GetTab",
  );
  expect(rpc.qevalStructured).not.toHaveBeenCalled();
  const copy = document.querySelector<HTMLButtonElement>("[data-copy]")!;
  await vi.waitFor(() => expect(copy.disabled).toBe(false));
  const source = document.querySelector(
    ".tavern-demo details code",
  )?.textContent;
  expect(source).toContain("export type Tab = ");
  expect(source).toContain("async GetTab(tabID: bigint): Promise<Tab>");
  copy.click();
  expect(writeText).toHaveBeenCalledExactlyOnceWith(source);
});

test("reuses the discovered schema and allows retry after an unstable-height read", async () => {
  await open();
  const run = document.querySelector<HTMLButtonElement>("[data-run]")!;
  const status = document.querySelector("[data-read-status]")!;
  const result = document.querySelector<HTMLPreElement>("[data-result]")!;
  const first = Promise.withResolvers<StructuredRead>();
  rpc.qevalStructured.mockReturnValueOnce(first.promise);
  run.click();
  expect(run.disabled).toBe(true);
  expect(status.textContent).toBe("Reading the tab from Onyx…");
  await vi.waitFor(() =>
    expect(rpc.qevalStructured).toHaveBeenCalledExactlyOnceWith(
      `${realm}.GetTab(int64(1))`,
      schema,
    ),
  );
  first.reject(new OnyxError("unstable-height", "commit changed"));
  await vi.waitFor(() => expect(run.disabled).toBe(false));
  expect(status.textContent).toBe("Onyx advanced during the read. Try again.");

  const value = { ID: 9007199254740993n, Members: [{ Name: "A member" }] };
  rpc.qevalStructured.mockResolvedValueOnce({ height: 12n, value });
  run.click();
  await vi.waitFor(() => expect(result.hidden).toBe(false));
  expect(JSON.parse(result.textContent ?? "")).toEqual({
    ID: "9007199254740993n",
    Members: [{ Name: "A member" }],
  });
  expect(status.textContent).toContain(
    "Bigints are shown as strings ending in n.",
  );
  expect(value.ID).toBe(9007199254740993n);
  expect(rpc.discoverNamedResult).toHaveBeenCalledTimes(1);
  expect(fallback.qfuncs).not.toHaveBeenCalled();
  expect(fallback.discoverNamedResult).not.toHaveBeenCalled();
  expect(fallback.qevalStructured).not.toHaveBeenCalled();
});

test("retries failed schema discovery without making a read", async () => {
  rpc.discoverNamedResult.mockRejectedValueOnce(new Error("unavailable"));
  await open();
  const copy = document.querySelector<HTMLButtonElement>("[data-copy]")!;
  const retry = document.querySelector<HTMLButtonElement>("[data-retry]")!;
  await vi.waitFor(() => expect(retry.hidden).toBe(false));
  expect(copy.disabled).toBe(true);
  retry.click();
  await vi.waitFor(() => expect(copy.disabled).toBe(false));
  expect(rpc.discoverNamedResult).toHaveBeenCalledTimes(2);
  expect(rpc.qevalStructured).not.toHaveBeenCalled();
});

test("recovers signature and schema discovery and restarts a failed structured operation on Cumulo", async () => {
  rpc.qfuncs.mockRejectedValueOnce(
    new OnyxError("http", "vm/qfuncs: HTTP 502", { httpStatus: 502 }),
  );
  rpc.discoverNamedResult.mockRejectedValueOnce(
    new OnyxError("network", "metadata request failed"),
  );
  rpc.qevalStructured.mockRejectedValueOnce(
    new OnyxError("timeout", "object request timed out"),
  );
  fallback.qevalStructured.mockResolvedValueOnce({
    height: 12n,
    value: { ID: 1n, Members: [] },
  });

  await open();
  const run = document.querySelector<HTMLButtonElement>("[data-run]")!;
  expect(fallback.qfuncs).toHaveBeenCalledExactlyOnceWith(realm);
  expect(rpc.qevalStructured).not.toHaveBeenCalled();
  expect(fallback.qevalStructured).not.toHaveBeenCalled();
  run.click();
  const result = document.querySelector<HTMLPreElement>("[data-result]")!;
  await vi.waitFor(() => expect(result.hidden).toBe(false));
  expect(JSON.parse(result.textContent ?? "")).toEqual({
    ID: "1n",
    Members: [],
  });
  const expression = `${realm}.GetTab(int64(1))`;
  expect(fallback.discoverNamedResult).toHaveBeenCalledExactlyOnceWith(
    realm,
    "GetTab",
  );
  expect(rpc.qevalStructured).toHaveBeenCalledExactlyOnceWith(
    expression,
    schema,
  );
  expect(fallback.qevalStructured).toHaveBeenCalledExactlyOnceWith(
    expression,
    schema,
  );
});

test("reports both endpoints failing during function discovery and allows a new selection", async () => {
  rpc.qfuncs.mockRejectedValueOnce(
    new OnyxError("http", "vm/qfuncs: HTTP 503", { httpStatus: 503 }),
  );
  fallback.qfuncs.mockRejectedValueOnce(
    new OnyxError("http", "vm/qfuncs: HTTP 504", { httpStatus: 504 }),
  );
  window.history.replaceState(null, "", "/interact/?demo=tavern-tab");
  await import("../src/main.js");
  await vi.waitFor(() =>
    expect(document.querySelector("#functions-status")?.textContent).toBe(
      "Both Onyx RPC endpoints are unavailable. Select Tavern Tab to retry.",
    ),
  );
  expect(document.querySelector("[data-run]")).toBeNull();
  expect(fallback.qfuncs).toHaveBeenCalledExactlyOnceWith(realm);
  document
    .querySelector<HTMLButtonElement>('#realms [aria-pressed="true"]')!
    .click();
  await vi.waitFor(() =>
    expect(document.querySelector("[data-run]")).not.toBeNull(),
  );
  expect(rpc.qfuncs).toHaveBeenCalledTimes(2);
  expect(fallback.qfuncs).toHaveBeenCalledTimes(1);
});

test("reports both endpoints failing during a structured read", async () => {
  await open();
  rpc.qevalStructured.mockRejectedValueOnce(
    new OnyxError("network", "connection failed"),
  );
  fallback.qevalStructured.mockRejectedValueOnce(
    new OnyxError("timeout", "connection timed out"),
  );
  const run = document.querySelector<HTMLButtonElement>("[data-run]")!;
  run.click();
  await vi.waitFor(() => expect(run.disabled).toBe(false));
  expect(document.querySelector("[data-read-status]")?.textContent).toBe(
    "Both Onyx RPC endpoints are unavailable. Try again.",
  );
  expect(fallback.qevalStructured).toHaveBeenCalledTimes(1);
});

test.each([
  new OnyxError("abci", "realm error"),
  new OnyxError("unsupported-type", "schema error"),
  new OnyxError("http", "HTTP 500", { httpStatus: 500 }),
])("does not fail over for %s", async (error) => {
  await open();
  rpc.qevalStructured.mockRejectedValueOnce(error);
  const run = document.querySelector<HTMLButtonElement>("[data-run]")!;
  run.click();
  await vi.waitFor(() => expect(run.disabled).toBe(false));
  expect(document.querySelector("[data-read-status]")?.textContent).toBe(
    "The tab could not be read. Try again.",
  );
  expect(fallback.qevalStructured).not.toHaveBeenCalled();
});
