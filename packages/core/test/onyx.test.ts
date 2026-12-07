import { afterEach, expect, test, vi } from "vitest";
import { encodeStringArgument, OnyxClient, OnyxError } from "../src/index.js";

const rpcUrl = "https://rpc.example.test/onyx";
const client = new OnyxClient(rpcUrl);
const envelope = { jsonrpc: "2.0", id: "typeglass" };
const stringType = { "@type": "/gno.PrimitiveType", value: "16" };
const int64Type = { "@type": "/gno.PrimitiveType", value: "1024" };

afterEach(() => vi.unstubAllGlobals());

function rpcResponse(value: unknown): Response {
  return Response.json(value);
}

function abciResponse(base: unknown): Response {
  return rpcResponse({
    ...envelope,
    result: { response: { ResponseBase: base } },
  });
}

function success(payload: unknown): Response {
  return abciResponse({
    Error: null,
    Data: Buffer.from(JSON.stringify(payload), "utf8").toString("base64"),
  });
}

function mockFetch(response: Response) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

test("checks the scalar result against the signature using the shared decoder", async () => {
  mockFetch(success({ results: [{ T: int64Type, N: "AQAAAAAAIAA=" }] }));
  await expect(client.qevalScalar("realm.Read()", "int64")).resolves.toBe(
    9007199254740993n,
  );

  mockFetch(success({ results: [{ T: int64Type, N: "AQAAAAAAIAA=" }] }));
  await expect(
    client.qevalScalar("realm.Read()", "string"),
  ).rejects.toMatchObject({
    kind: "malformed-value",
    message: "Expected exactly one string result",
  });

  mockFetch(success({ results: [] }));
  await expect(
    client.qevalScalar("realm.Read()", "int64"),
  ).rejects.toMatchObject({
    kind: "malformed-value",
    message: "Expected exactly one int64 result",
  });
});

test("encodes an untrusted string as exactly one Gno literal", () => {
  const input = '"); Other(\\x)\n\u2028🥭\u0000';
  const encoded = encodeStringArgument(input);
  expect(encoded).toContain('\\"); Other(\\\\x)\\n\\u2028');
  expect(JSON.parse(encoded)).toBe(input);
  expect(() => encodeStringArgument("\ud800")).toThrow(TypeError);
  expect(() => encodeStringArgument(1 as unknown as string)).toThrow(TypeError);
});

test("decodes the Onyx catalog Count response with omitted int64 zero", async () => {
  mockFetch(
    success({
      results: [{ T: { "@type": "/gno.PrimitiveType", value: "1024" } }],
    }),
  );
  await expect(
    client.qevalScalar(
      "gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/catalog/v0.Count()",
      "int64",
    ),
  ).resolves.toBe(0n);
});

test("discovers function signatures with the documented ABCI request", async () => {
  const fetch = mockFetch(
    success([
      {
        FuncName: "PrecisionSample",
        Params: null,
        Results: [{ Name: ".res.0", Type: "int64", Value: "" }],
      },
      {
        FuncName: "SetLabel",
        Params: [{ Name: "label", Type: "string", Value: "" }],
        Results: null,
      },
    ]),
  );
  const realm = "gno.land/r/example/verification";

  await expect(client.qfuncs(realm)).resolves.toEqual([
    {
      name: "PrecisionSample",
      params: [],
      results: [{ name: ".res.0", type: "int64" }],
    },
    {
      name: "SetLabel",
      params: [{ name: "label", type: "string" }],
      results: [],
    },
  ]);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    rpcUrl,
    expect.objectContaining({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...envelope,
        method: "abci_query",
        params: {
          path: "vm/qfuncs",
          data: Buffer.from(realm).toString("base64"),
        },
      }),
      signal: expect.any(AbortSignal),
    }),
  );
});

test("encodes UTF-8 expressions and decodes inline strings and signed int64s in order", async () => {
  const fetch = mockFetch(
    success({
      results: [
        { T: stringType, V: { "@type": "/gno.StringValue", value: "Ìwé" } },
        { T: stringType, V: { "@type": "/gno.StringValue", value: "" } },
        { T: int64Type, N: "AQAAAAAAIAA=" },
        { T: int64Type, N: "/////////38=" },
        { T: int64Type, N: "AAAAAAAAAIA=" },
        { T: int64Type, N: "//////////8=" },
        { T: int64Type, N: "AAAAAAAAAAA=" },
      ],
    }),
  );
  const expression = 'gno.land/r/example/scalars.Read("Ìwé")';

  await expect(client.qeval(expression)).resolves.toEqual([
    "Ìwé",
    "",
    9007199254740993n,
    9223372036854775807n,
    -9223372036854775808n,
    -1n,
    0n,
  ]);
  expect(fetch.mock.calls[0][1]?.body).toBe(
    JSON.stringify({
      ...envelope,
      method: "abci_query",
      params: {
        path: "vm/qeval_json",
        data: Buffer.from(expression).toString("base64"),
      },
    }),
  );
});

test.each([
  [
    "short int64",
    { T: int64Type, N: "AQ==" },
    "malformed-value",
    /eight bytes/,
  ],
  [
    "invalid int64 base64",
    { T: int64Type, N: "!!!!!!!!" },
    "malformed-value",
    /int64 base64/,
  ],
  [
    "null int64 payload",
    { T: int64Type, N: null },
    "malformed-value",
    /int64 base64/,
  ],
  [
    "numeric int64 payload",
    { T: int64Type, N: 0 },
    "malformed-value",
    /int64 base64/,
  ],
  [
    "empty explicit int64 payload",
    { T: int64Type, N: "" },
    "malformed-value",
    /eight bytes/,
  ],
  [
    "inline value with an int64 tag",
    { T: int64Type, V: { "@type": "/gno.StringValue", value: "0" } },
    "malformed-value",
    /unexpected inline payload/,
  ],
  [
    "missing inline tag",
    { T: stringType, V: { value: "0" } },
    "malformed-value",
    /inline string/,
  ],
  [
    "missing type tag",
    { T: { value: "1024" } },
    "malformed-value",
    /Gno type tag/,
  ],
  [
    "wrong type tag",
    { T: { "@type": "/gno.RefType", value: "1024" } },
    "unsupported-value",
    /RefType/,
  ],
  [
    "unknown kind",
    { T: { "@type": "/gno.PrimitiveType", value: "32" } },
    "unsupported-value",
    /32/,
  ],
])("rejects %s", async (_label, value, kind, message) => {
  mockFetch(success({ results: [value] }));
  await expect(client.qeval("realm.Read()")).rejects.toMatchObject({
    kind,
    message,
  });
});

test.each([
  ["HTTP", new Response("Service unavailable", { status: 503 }), "http"],
  [
    "JSON-RPC",
    rpcResponse({
      ...envelope,
      error: { code: -32602, message: "Invalid params" },
    }),
    "json-rpc",
  ],
  [
    "ABCI",
    abciResponse({ Error: { "@type": "/vm.InvalidExprError" }, Data: null }),
    "abci",
  ],
  [
    "wrong response ID",
    rpcResponse({ ...envelope, id: "other" }),
    "invalid-response",
  ],
  ["invalid response JSON", new Response("{"), "invalid-response"],
  [
    "missing ABCI base",
    rpcResponse({ ...envelope, result: { response: {} } }),
    "invalid-response",
  ],
  [
    "invalid ABCI base64",
    abciResponse({ Error: null, Data: "!!!!" }),
    "invalid-response",
  ],
  [
    "invalid ABCI UTF-8",
    abciResponse({ Error: null, Data: "/w==" }),
    "invalid-response",
  ],
  [
    "invalid ABCI JSON",
    abciResponse({ Error: null, Data: "ew==" }),
    "invalid-response",
  ],
  ["invalid evaluation shape", success({ results: null }), "invalid-response"],
])("distinguishes %s failures", async (_label, response, kind) => {
  mockFetch(response);
  const result = client.qeval("realm.Read()");
  await expect(result).rejects.toBeInstanceOf(OnyxError);
  await expect(result).rejects.toMatchObject({ kind });
});

test("rejects a malformed discovery signature", async () => {
  mockFetch(
    success([
      { FuncName: "Read", Params: [], Results: [{ Name: ".res.0", Type: 1 }] },
    ]),
  );
  await expect(
    client.qfuncs("gno.land/r/example/scalars"),
  ).rejects.toMatchObject({
    kind: "invalid-response",
    message: "Invalid qfuncs Results field",
  });
});

test("classifies a network rejection", async () => {
  const cause = new TypeError("fetch failed");
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>().mockRejectedValue(cause),
  );
  await expect(client.qeval("realm.Read()")).rejects.toMatchObject({
    kind: "network",
    cause,
  });
});

test("applies the request timeout while reading the response body", async () => {
  vi.stubGlobal("fetch", async (_url: string, { signal }: RequestInit) => {
    const body = new ReadableStream({
      start(controller) {
        signal?.addEventListener(
          "abort",
          () => controller.error(signal.reason),
          { once: true },
        );
      },
    });
    return new Response(body);
  });

  const shortDeadline = new OnyxClient(rpcUrl, { timeoutMs: 10 });
  await expect(shortDeadline.qeval("realm.Read()")).rejects.toMatchObject({
    kind: "timeout",
  });
});
