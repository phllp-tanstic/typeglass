import { afterEach, expect, test, vi } from "vitest";
import {
  encodeInt64Argument,
  OnyxClient,
  type NamedResultSchema,
} from "../src/index.js";

const client = new OnyxClient("https://rpc.example.test");
const packagePath = "gno.land/r/example/records";
const parentType = packagePath + ".Record";
const childType = packagePath + ".Item";
const objectPrefix = "1".repeat(40);
const rootId = objectPrefix + ":1";
const listId = objectPrefix + ":2";
const childId = objectPrefix + ":3";
const hash = "2".repeat(40);
const int64 = { kind: "primitive", code: "1024" } as const;
const schema: NamedResultSchema = {
  rootTypeId: parentType,
  signature: {
    name: "Read",
    params: [],
    results: [{ name: ".res.0", type: "struct{...}" }],
  },
  types: [
    {
      typeId: parentType,
      packagePath,
      name: "Record",
      base: {
        kind: "struct",
        fields: [
          { name: "ID", type: int64 },
          {
            name: "Items",
            type: {
              kind: "slice",
              element: { kind: "named", typeId: childType },
            },
          },
        ],
      },
    },
    {
      typeId: childType,
      packagePath,
      name: "Item",
      base: { kind: "struct", fields: [{ name: "Amount", type: int64 }] },
    },
  ],
};

const refType = (id: string) => ({ "@type": "/gno.RefType", ID: id });
const ref = (id: string) => ({
  "@type": "/gno.RefValue",
  ObjectID: id,
  Hash: hash,
});
const refValue = (type: string, id: string) => ({
  T: refType(type),
  V: ref(id),
});
const intValue = { T: { "@type": "/gno.PrimitiveType", value: "1024" } };

function fixture() {
  const evaluation = { results: [refValue(parentType, rootId)] };
  const id = { ...intValue, N: "AQAAAAAAIAA=" };
  const list = {
    T: { "@type": "/gno.SliceType", Elt: refType(childType), Vrd: false },
    V: {
      "@type": "/gno.SliceValue",
      Base: ref(listId),
      Offset: "1",
      Length: "1",
      Maxcap: "1",
    },
  };
  const root = {
    "@type": "/gno.StructValue",
    ObjectInfo: { ID: rootId, Hash: hash },
    Fields: [id, list],
  };
  const backing = {
    "@type": "/gno.ArrayValue",
    ObjectInfo: { ID: listId, Hash: hash },
    List: [null, refValue(childType, childId)],
  };
  const amount = { T: { ...intValue.T } };
  const child = {
    "@type": "/gno.StructValue",
    ObjectInfo: { ID: childId, Hash: hash },
    Fields: [amount],
  };
  return { evaluation, list, root, backing, child, amount };
}

const commit = (height: string) => ({ height, hash: "hash-" + height });

function stubRpc(
  data:
    | ReturnType<typeof fixture>
    | ((height: string) => ReturnType<typeof fixture>) = fixture(),
  commits = [
    { height: "10", hash: "hash-10" },
    { height: "10", hash: "hash-10" },
  ],
  responseHeight = "0",
) {
  const requests: Array<{ path: string; height: string; input: string }> = [];
  let cursor = 0;
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const { method, id, params } = JSON.parse(String(init.body));
    let response: unknown;
    if (method === "abci_info") {
      const commit = commits[cursor++];
      response = {
        ResponseBase: { Error: null },
        LastBlockHeight: commit.height,
        LastBlockAppHash: commit.hash,
      };
    } else {
      const input = Buffer.from(params.data, "base64").toString("utf8");
      requests.push({ path: params.path, height: params.height, input });
      const values = typeof data === "function" ? data(params.height) : data;
      const objects = {
        [rootId]: values.root,
        [listId]: values.backing,
        [childId]: values.child,
      };
      const payload =
        params.path === "vm/qeval_json"
          ? values.evaluation
          : { objectid: input, value: objects[input] };
      response = {
        Height: responseHeight,
        ResponseBase: {
          Error: null,
          Data: Buffer.from(JSON.stringify(payload)).toString("base64"),
        },
      };
    }
    return Response.json({ jsonrpc: "2.0", id, result: { response } });
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, requests };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("requests one height, applies the slice offset, and preserves int64 precision and omitted zero", async () => {
  const { requests } = stubRpc();
  const expression = packagePath + ".Read()";
  await expect(client.qevalStructured(expression, schema)).resolves.toEqual({
    height: 10n,
    value: { ID: 9007199254740993n, Items: [{ Amount: 0n }] },
  });
  expect(requests).toEqual([
    { path: "vm/qeval_json", height: "10", input: expression },
    ...[rootId, listId, childId].map((input) => ({
      path: "vm/qobject_json",
      height: "10",
      input,
    })),
  ]);
});

test.each([
  [
    "malformed ID",
    (data: ReturnType<typeof fixture>) => {
      data.evaluation.results[0].V.ObjectID = "../wrong";
    },
    /reference/,
  ],
  [
    "wrong hash",
    (data: ReturnType<typeof fixture>) => {
      data.backing.ObjectInfo.Hash = "3".repeat(40);
    },
    /hash/,
  ],
  [
    "wrong object ID",
    (data: ReturnType<typeof fixture>) => {
      data.child.ObjectInfo.ID = rootId;
    },
    /object kind, ID/,
  ],
  [
    "negative offset",
    (data: ReturnType<typeof fixture>) => {
      data.list.V.Offset = "-1";
    },
    /slice offset/,
  ],
  [
    "length over capacity",
    (data: ReturnType<typeof fixture>) => {
      data.list.V.Length = "2";
    },
    /capacity/,
  ],
  [
    "capacity over backing",
    (data: ReturnType<typeof fixture>) => {
      data.list.V.Maxcap = "2";
    },
    /backing array/,
  ],
  [
    "mismatched field type",
    (data: ReturnType<typeof fixture>) => {
      data.amount.T.value = "16";
    },
    /Items\[0\]\.Amount.*type/,
  ],
  [
    "mismatched element type",
    (data: ReturnType<typeof fixture>) => {
      data.list.T.Elt.ID = parentType;
    },
    /Items\[\].*type/,
  ],
])("rejects %s", async (_case, mutate, message) => {
  const data = fixture();
  mutate(data);
  const { fetch, requests } = stubRpc(data, ["10", "11"].map(commit));
  await expect(
    client.qevalStructured("realm.Read()", schema),
  ).rejects.toMatchObject({ kind: "malformed-value", message });
  expect(requests.filter(({ path }) => path === "vm/qeval_json")).toHaveLength(
    1,
  );
  expect(fetch).toHaveBeenCalledTimes(requests.length + 1);
});

test("deduplicates repeated objects while checking every reference", async () => {
  const data = fixture();
  data.list.V.Offset = "0";
  data.list.V.Length = data.list.V.Maxcap = "2";
  data.backing.List[0] = refValue(childType, childId);
  const { requests } = stubRpc(data);
  const read = await client.qevalStructured("realm.Read()", schema);
  expect(read.value).toEqual({
    ID: 9007199254740993n,
    Items: [{ Amount: 0n }, { Amount: 0n }],
  });
  expect(requests.filter(({ input }) => input === childId)).toHaveLength(1);
});

test("parallel object lookups are bounded and preserve slice order", async () => {
  const data = fixture();
  const ids = Array.from({ length: 6 }, (_, i) => objectPrefix + ":" + (i + 3));
  data.backing.List = ids.map((id) => refValue(childType, id));
  data.list.V.Offset = "0";
  data.list.V.Length = data.list.V.Maxcap = "6";
  const { fetch } = stubRpc(data);
  const respond = fetch.getMockImplementation()!;
  let inFlight = 0;
  let peak = 0;
  fetch.mockImplementation(async (url, init) => {
    const { id, params } = JSON.parse(String(init.body));
    const input =
      params.data && Buffer.from(params.data, "base64").toString("utf8");
    if (params.path !== "vm/qobject_json" || !ids.includes(input))
      return respond(url, init);
    peak = Math.max(peak, ++inFlight);
    const index = ids.indexOf(input);
    await new Promise((resolve) => setTimeout(resolve, ids.length - index));
    inFlight--;
    const bytes = Buffer.alloc(8);
    bytes.writeBigInt64LE(BigInt(index));
    const payload = {
      objectid: input,
      value: {
        ...data.child,
        ObjectInfo: { ID: input, Hash: hash },
        Fields: [{ ...intValue, N: bytes.toString("base64") }],
      },
    };
    return Response.json({
      jsonrpc: "2.0",
      id,
      result: {
        response: {
          Height: "0",
          ResponseBase: {
            Error: null,
            Data: Buffer.from(JSON.stringify(payload)).toString("base64"),
          },
        },
      },
    });
  });
  await expect(
    client.qevalStructured("realm.Read()", schema),
  ).resolves.toMatchObject({
    value: { Items: ids.map((_, i) => ({ Amount: BigInt(i) })) },
  });
  expect(peak).toBe(4);
});

test("bounds a decoded slice before fetching its backing reference", async () => {
  const data = fixture();
  data.list.V.Length = data.list.V.Maxcap = "4097";
  const { requests } = stubRpc(data);
  await expect(
    client.qevalStructured("realm.Read()", schema),
  ).rejects.toMatchObject({ kind: "value-limit" });
  expect(requests.map(({ input }) => input)).toEqual(["realm.Read()", rootId]);
});

test("re-evaluates and fetches every object again after a changed commit", async () => {
  const later = fixture();
  Object.assign(later.amount, { N: "AgAAAAAAAAA=" });
  const { requests } = stubRpc(
    (height) => (height === "11" ? later : fixture()),
    ["10", "11", "11", "11"].map(commit),
  );
  await expect(client.qevalStructured("realm.Read()", schema)).resolves.toEqual(
    {
      height: 11n,
      value: { ID: 9007199254740993n, Items: [{ Amount: 2n }] },
    },
  );
  expect(requests.map(({ height, input }) => [height, input])).toEqual(
    ["10", "11"].flatMap((height) =>
      ["realm.Read()", rootId, listId, childId].map((input) => [height, input]),
    ),
  );
});

test("retries a changed app hash even if the height matches", async () => {
  const first = commit("10");
  const second = { ...first, hash: "different-app-hash" };
  const { requests } = stubRpc(fixture(), [first, second, second, second]);
  await expect(
    client.qevalStructured("realm.Read()", schema),
  ).resolves.toMatchObject({ height: 10n });
  expect(requests.filter(({ path }) => path === "vm/qeval_json")).toHaveLength(
    2,
  );
});

test("surfaces instability at the attempt limit", async () => {
  const { requests } = stubRpc(
    fixture(),
    Array.from({ length: 24 }, (_, i) => commit(String(i + 10))),
  );
  await expect(
    client.qevalStructured("realm.Read()", schema),
  ).rejects.toMatchObject({ kind: "unstable-height" });
  expect(requests.filter(({ path }) => path === "vm/qeval_json")).toHaveLength(
    12,
  );
});

test("the total budget aborts an in-flight retry and surfaces the instability", async () => {
  vi.useFakeTimers();
  const { fetch } = stubRpc(fixture(), ["10", "11", "11"].map(commit));
  const respond = fetch.getMockImplementation()!;
  let pending: AbortSignal | undefined;
  fetch.mockImplementation((url, init) => {
    if (fetch.mock.calls.length < 9) return respond(url, init);
    pending = init.signal!;
    return new Promise((_, reject) => {
      pending!.addEventListener("abort", () => reject(pending!.reason), {
        once: true,
      });
    });
  });
  const result = expect(
    client.qevalStructured("realm.Read()", schema),
  ).rejects.toMatchObject({
    kind: "unstable-height",
  });
  await vi.advanceTimersByTimeAsync(44_999);
  expect(pending?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await result;
  expect(pending?.aborted).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(9);
});

test.each([
  ["http", () => new Response(null, { status: 503 })],
  [
    "abci",
    () =>
      Response.json({
        jsonrpc: "2.0",
        id: "typeglass",
        result: {
          response: {
            ResponseBase: { Error: { "@type": "/std.InternalError" } },
          },
        },
      }),
  ],
  [
    "json-rpc",
    () =>
      Response.json({
        jsonrpc: "2.0",
        id: "typeglass",
        error: { code: -32602, message: "Invalid parameters" },
      }),
  ],
  [
    "network",
    () => {
      throw new TypeError("Failed to fetch");
    },
  ],
])("returns %s errors immediately", async (kind, respondWithError) => {
  const { fetch } = stubRpc();
  fetch
    .mockImplementationOnce(fetch.getMockImplementation()!)
    .mockImplementationOnce(async () => respondWithError());
  await expect(
    client.qevalStructured("realm.Read()", schema),
  ).rejects.toMatchObject({ kind });
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("rejects an explicit conflicting response height", async () => {
  stubRpc(fixture(), undefined, "11");
  await expect(
    client.qevalStructured("realm.Read()", schema),
  ).rejects.toMatchObject({
    kind: "invalid-response",
    message: /height does not match/,
  });
});

test("encodes exact signed int64 arguments and rejects non-bigint and overflow", () => {
  expect(encodeInt64Argument(-9223372036854775808n)).toBe(
    "int64(-9223372036854775808)",
  );
  expect(encodeInt64Argument(9223372036854775807n)).toBe(
    "int64(9223372036854775807)",
  );
  expect(() => encodeInt64Argument(1 as unknown as bigint)).toThrow(TypeError);
  expect(() => encodeInt64Argument(9223372036854775808n)).toThrow(RangeError);
});
