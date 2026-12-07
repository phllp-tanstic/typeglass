import { afterEach, expect, test, vi } from "vitest";
import { emitTypeScriptDeclarations, OnyxClient } from "../src/index.js";

const realm = "gno.land/r/example/catalog";
const rootId = realm + ".Catalog";
const itemId = realm + ".Item";
const client = new OnyxClient("https://rpc.example.test/");
const primitive = { "@type": "/gno.PrimitiveType", value: "16" };
const signature = [
  {
    FuncName: "Read",
    Params: null,
    Results: [{ Name: ".res.0", Type: "struct{...}" }],
  },
];
const doc = {
  package_path: realm,
  funcs: [
    { name: "Read", type: "Item", params: [], results: [{ type: "Item" }] },
    { name: "Read", type: "", params: [], results: [{ type: "Catalog" }] },
  ],
  types: [{ name: "Catalog", alias: false, kind: "struct" }],
};

const struct = (fields: unknown) => ({
  "@type": "/gno.StructType",
  Fields: fields,
});
const slice = (element: unknown) => ({
  "@type": "/gno.SliceType",
  Elt: element,
});
const reference = (id: string) => ({ "@type": "/gno.RefType", ID: id });
const declared = (owner: string, name: string, base: unknown) => ({
  "@type": "/gno.DeclaredType",
  PkgPath: owner,
  Name: name,
  Base: base,
});
const typeReply = (name: string, base: unknown) => ({
  typeid: realm + "." + name,
  type: declared(realm, name, base),
});

function stubQueries(replies: Readonly<Record<string, unknown>>) {
  const queries: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { id, params } = JSON.parse(String(init.body));
    const input = Buffer.from(params.data, "base64").toString("utf8");
    const key = params.path + " " + input;
    queries.push(key);
    expect(Object.hasOwn(replies, key), key).toBe(true);
    const reply = replies[key];
    if (reply instanceof Response) return reply;
    return Response.json({
      jsonrpc: "2.0",
      id,
      result: {
        response: {
          ResponseBase: {
            Error: null,
            Data: Buffer.from(JSON.stringify(reply)).toString("base64"),
          },
        },
      },
    });
  });
  return queries;
}

function metadata(root: unknown, packageDoc: unknown = doc) {
  return {
    ["vm/qfuncs " + realm]: signature,
    ["vm/qdoc " + realm]: packageDoc,
    ["vm/qtype_json " + rootId]: root,
  };
}

afterEach(() => vi.unstubAllGlobals());

test("resolves declared and referenced types once, preserving field order and cycles by ID", async () => {
  const root = typeReply(
    "Catalog",
    struct([
      { Name: "Items", Type: slice(declared(realm, "Item", struct([]))) },
      { Name: "Featured", Type: reference(itemId) },
    ]),
  );
  const item = typeReply(
    "Item",
    struct([
      { Name: "Name", Type: primitive },
      { Name: "Addr", Type: declared(".uverse", "address", primitive) },
      { Name: "Catalogs", Type: slice(reference(rootId)) },
    ]),
  );
  const queries = stubQueries({
    ...metadata(root),
    ["vm/qtype_json " + itemId]: item,
  });

  const graph = await client.discoverNamedResult(realm, "Read");
  expect(graph).toEqual({
    signature: {
      name: "Read",
      params: [],
      results: [{ name: ".res.0", type: "struct{...}" }],
    },
    rootTypeId: rootId,
    types: [
      {
        typeId: rootId,
        packagePath: realm,
        name: "Catalog",
        base: {
          kind: "struct",
          fields: [
            {
              name: "Items",
              type: {
                kind: "slice",
                element: { kind: "named", typeId: itemId },
              },
            },
            { name: "Featured", type: { kind: "named", typeId: itemId } },
          ],
        },
      },
      {
        typeId: itemId,
        packagePath: realm,
        name: "Item",
        base: {
          kind: "struct",
          fields: [
            { name: "Name", type: { kind: "primitive", code: "16" } },
            {
              name: "Addr",
              type: {
                kind: "builtin",
                name: "address",
                base: { kind: "primitive", code: "16" },
              },
            },
            {
              name: "Catalogs",
              type: {
                kind: "slice",
                element: { kind: "named", typeId: rootId },
              },
            },
          ],
        },
      },
    ],
  });
  expect(queries).toEqual([
    "vm/qfuncs " + realm,
    "vm/qdoc " + realm,
    "vm/qtype_json " + rootId,
    "vm/qtype_json " + itemId,
  ]);
});

test("rejects an unresolved local declaration before querying a type ID", async () => {
  const queries = stubQueries(metadata(null, { ...doc, types: null }));
  await expect(client.discoverNamedResult(realm, "Read")).rejects.toMatchObject(
    {
      kind: "unresolved-type",
      message: /local type declaration for Catalog/,
    },
  );
  expect(queries).toEqual(["vm/qfuncs " + realm, "vm/qdoc " + realm]);
});

test("preserves ABCI errors for a nested type whose schema is unavailable", async () => {
  const root = typeReply(
    "Catalog",
    struct([{ Name: "Items", Type: slice(reference(itemId)) }]),
  );
  const onyxError = { "@type": "/vm.InvalidExprError" };
  stubQueries({
    ...metadata(root),
    ["vm/qtype_json " + itemId]: Response.json({
      jsonrpc: "2.0",
      id: "typeglass",
      result: { response: { ResponseBase: { Error: onyxError, Data: null } } },
    }),
  });
  await expect(client.discoverNamedResult(realm, "Read")).rejects.toMatchObject(
    {
      kind: "abci",
      message: expect.stringContaining(itemId),
      cause: { Error: onyxError },
    },
  );
});

const root = typeReply("Catalog", struct([]));

test("preserves unsupported Gno field tags so the emitter can diagnose them", async () => {
  stubQueries(
    metadata(
      typeReply(
        "Catalog",
        struct([{ Name: "Lookup", Type: { "@type": "/gno.MapType" } }]),
      ),
    ),
  );

  const schema = await client.discoverNamedResult(realm, "Read");
  const emitted = emitTypeScriptDeclarations(schema);
  expect(emitted.source).toContain("  Lookup: unknown;");
  expect(emitted.diagnostics).toEqual([
    {
      code: "unsupported-type",
      path: [rootId, "Lookup"],
      detail: "/gno.MapType",
    },
  ]);
});

test.each([
  ["qdoc owner", root, { ...doc, package_path: realm + "/other" }],
  ["qdoc arity", root, { ...doc, funcs: [{ ...doc.funcs[1], results: [] }] }],
  [
    "qdoc alias flag",
    root,
    { ...doc, types: [{ ...doc.types[0], alias: "false" }] },
  ],
  ["type ID echo", { ...root, typeid: itemId }, doc],
  [
    "declared owner",
    { ...root, type: { ...root.type, PkgPath: realm + "/other" } },
    doc,
  ],
  ["declared name", { ...root, type: { ...root.type, Name: "Item" } }, doc],
  ["struct fields", typeReply("Catalog", struct({})), doc],
  [
    "slice element",
    typeReply("Catalog", struct([{ Name: "Items", Type: slice(null) }])),
    doc,
  ],
  [
    "reference ID",
    typeReply("Catalog", struct([{ Name: "Items", Type: reference("Item") }])),
    doc,
  ],
])("rejects malformed %s metadata", async (_case, reply, packageDoc) => {
  stubQueries(metadata(reply, packageDoc));
  await expect(client.discoverNamedResult(realm, "Read")).rejects.toMatchObject(
    {
      kind: "invalid-response",
    },
  );
});

test("bounds distinct named lookups before issuing requests for queued fields", async () => {
  const fields = Array.from({ length: 32 }, (_, i) => ({
    Name: "Item" + i,
    Type: reference(realm + ".Item" + i),
  }));
  const queries = stubQueries(metadata(typeReply("Catalog", struct(fields))));
  await expect(client.discoverNamedResult(realm, "Read")).rejects.toMatchObject(
    { kind: "schema-limit" },
  );
  expect(queries).toHaveLength(3);
});

test("bounds inline type descriptor depth", async () => {
  let nested: unknown = primitive;
  for (let i = 0; i < 33; i++) nested = slice(nested);
  stubQueries(
    metadata(typeReply("Catalog", struct([{ Name: "Items", Type: nested }]))),
  );
  await expect(client.discoverNamedResult(realm, "Read")).rejects.toMatchObject(
    { kind: "schema-limit" },
  );
});
