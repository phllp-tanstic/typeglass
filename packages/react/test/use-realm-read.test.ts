// @vitest-environment jsdom
import { OnyxError } from "@typeglass/core";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useRealmRead, type RealmReadResult } from "../src/index.js";

interface RecordResult {
  readonly id: bigint;
  readonly name: string;
}

const roots: Root[] = [];

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function mount(read: (id: bigint) => Promise<RecordResult>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  let last: RealmReadResult<RecordResult>;
  function Probe({ id }: { id: bigint }) {
    last = useRealmRead(read, id);
    return createElement("button", { onClick: last.refetch }, "Refetch");
  }
  return {
    render: (id: bigint) =>
      act(async () => root.render(createElement(Probe, { id }))),
    result: () => last,
    refetch: () => act(async () => container.querySelector("button")?.click()),
  };
}

test("preserves bigint arguments and results without refetching on identical inputs", async () => {
  const id = 9007199254740993n;
  const response = Promise.withResolvers<RecordResult>();
  const read = vi
    .fn<(id: bigint) => Promise<RecordResult>>()
    .mockReturnValue(response.promise);
  const view = mount(read);

  await view.render(id);
  expect(view.result()).toMatchObject({ status: "loading", data: undefined });
  expect(read).toHaveBeenCalledExactlyOnceWith(id);
  await act(async () => response.resolve({ id, name: "Large ID" }));
  expect(view.result()).toMatchObject({
    status: "success",
    data: { id, name: "Large ID" },
  });

  await view.render(id);
  expect(read).toHaveBeenCalledTimes(1);
});

test.each(["success", "error"] as const)(
  "ignores a late %s after the input changes",
  async (outcome) => {
    const old = Promise.withResolvers<RecordResult>();
    const next = Promise.withResolvers<RecordResult>();
    const view = mount((id) => (id === 1n ? old.promise : next.promise));

    await view.render(1n);
    await view.render(2n);
    expect(view.result()).toMatchObject({ status: "loading", data: undefined });
    const latest = { id: 2n, name: "Latest" };
    await act(async () => next.resolve(latest));
    await act(async () => {
      if (outcome === "success") old.resolve({ id: 1n, name: "Stale" });
      else old.reject(new Error("Stale"));
    });
    expect(view.result()).toMatchObject({ status: "success", data: latest });
  },
);

test("surfaces the exact block-change error and recovers on manual refetch", async () => {
  const blockChange = new OnyxError(
    "unstable-height",
    "Application commit changed",
  );
  const retry = Promise.withResolvers<RecordResult>();
  const read = vi
    .fn<(id: bigint) => Promise<RecordResult>>()
    .mockRejectedValueOnce(blockChange)
    .mockReturnValueOnce(retry.promise);
  const view = mount(read);

  await view.render(1n);
  const failure = view.result();
  expect(failure.status).toBe("error");
  expect(failure.error).toBe(blockChange);
  await view.refetch();
  expect(read.mock.calls).toEqual([[1n], [1n]]);
  expect(view.result()).toMatchObject({ status: "loading", error: undefined });
  const recovered = { id: 1n, name: "Recovered" };
  await act(async () => retry.resolve(recovered));
  expect(view.result()).toMatchObject({ status: "success", data: recovered });
});
