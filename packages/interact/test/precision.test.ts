// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { FunctionSignature } from "@typeglass/core";
import { catalog } from "../src/catalog.js";

const precision =
  "gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification";
const signature = {
  name: "PrecisionSample",
  params: [],
  results: [{ name: "", type: "int64" }],
} satisfies FunctionSignature;

const rpc = vi.hoisted(() => ({
  qfuncs: vi.fn(),
  isRealmLive: vi.fn(),
  qevalScalar: vi.fn(),
}));

vi.mock("@typeglass/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@typeglass/core")>()),
  OnyxClient: class {
    qfuncs = rpc.qfuncs;
    isRealmLive = rpc.isRealmLive;
    qevalScalar = rpc.qevalScalar;
  },
}));

const html = readFileSync(
  resolve(import.meta.dirname, "../interact/index.html"),
  "utf8",
);

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
  rpc.isRealmLive.mockResolvedValue(true);
  rpc.qfuncs.mockResolvedValue([signature]);
  rpc.qevalScalar.mockImplementation((expression: string) =>
    Promise.resolve(
      expression.includes(".Lookup(")
        ? '{"v":1,"data":null,"next":null}'
        : '{"v":1,"data":[],"next":null}',
    ),
  );
});

afterEach(() => {
  document.body.replaceChildren();
});

async function open(search: string): Promise<void> {
  window.history.replaceState(null, "", "/interact/" + search);
  await import("../src/main.js");
  await vi.waitFor(() =>
    expect(document.querySelector("#functions li")).not.toBeNull(),
  );
}

test("keeps the catalog selected by default and scopes the action to the verification realm", async () => {
  await open("");
  expect(document.querySelector("#realm-path")?.textContent).toBe(catalog);
  expect(document.querySelector("#functions button")).toBeNull();
});

test.each([
  { ...signature, params: [{ name: "x", type: "int64" }] },
  { ...signature, results: [{ name: "", type: "string" }] },
  { ...signature, results: [...signature.results, ...signature.results] },
])("requires the exact discovered signature (%j)", async (incompatible) => {
  rpc.qfuncs.mockResolvedValue([incompatible]);
  await open("?demo=precision");
  expect(document.querySelector("#realm-path")?.textContent).toBe(precision);
  expect(document.querySelector("#functions button")).toBeNull();
});

test("runs only on click, disables the pending read, and renders a retried bigint result", async () => {
  await open("?demo=precision");
  expect(document.querySelector("#realm-path")?.textContent).toBe(precision);
  const button =
    document.querySelector<HTMLButtonElement>("#functions button")!;
  const output = document.querySelector("#functions output")!;
  const expression = `${precision}.PrecisionSample()`;
  expect(button.textContent).toBe("Run read");
  expect(rpc.qevalScalar).not.toHaveBeenCalledWith(expression, "int64");

  const first = Promise.withResolvers<bigint>();
  rpc.qevalScalar.mockReturnValueOnce(first.promise);
  button.click();
  expect(rpc.qevalScalar).toHaveBeenCalledWith(expression, "int64");
  expect(button.disabled).toBe(true);
  expect(output.textContent).toBe("Reading from Onyx…");
  first.reject(new Error("temporarily unavailable"));
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(output.textContent).toBe("The read failed. Try again.");

  rpc.qevalScalar.mockResolvedValueOnce(9007199254740995n);
  button.click();
  await vi.waitFor(() =>
    expect(output.textContent).toBe("9007199254740995n (bigint)"),
  );
  expect(button.disabled).toBe(false);
});
