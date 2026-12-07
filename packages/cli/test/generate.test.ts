import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { run } from "../src/generate.js";

const realm = "gno.land/r/example/catalog";
const functionName = "Read";
const rootTypeId = realm + ".Catalog";
const roots: string[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(
    roots.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

async function outputFile() {
  const root = await mkdtemp(join(tmpdir(), "typeglass-cli-"));
  roots.push(root);
  return join(root, "generated", "client.ts");
}

function args(out: string) {
  return [
    "generate",
    "--rpc",
    "https://rpc.example.test",
    "--realm",
    realm,
    "--function",
    functionName,
    "--out",
    out,
  ];
}

function stubMetadata(
  fieldType: Record<string, unknown>,
  parameterType = "int64",
) {
  stubMetadataReplies(
    new Map<string, unknown>([
      [
        "vm/qfuncs " + realm,
        [
          {
            FuncName: functionName,
            Params: [{ Name: "id", Type: parameterType }],
            Results: [{ Name: ".res.0", Type: "struct{...}" }],
          },
        ],
      ],
      [
        "vm/qdoc " + realm,
        {
          package_path: realm,
          funcs: [
            {
              name: functionName,
              type: "",
              params: [{ type: parameterType }],
              results: [{ type: "Catalog" }],
            },
          ],
          types: [{ name: "Catalog", alias: false, kind: "struct" }],
        },
      ],
      [
        "vm/qtype_json " + rootTypeId,
        {
          typeid: rootTypeId,
          type: {
            "@type": "/gno.DeclaredType",
            PkgPath: realm,
            Name: "Catalog",
            Base: {
              "@type": "/gno.StructType",
              Fields: [{ Name: "ID", Type: fieldType }],
            },
          },
        },
      ],
    ]),
  );
}

function stubMetadataReplies(replies: ReadonlyMap<string, unknown>) {
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { id, method, params } = JSON.parse(String(init.body));
    expect(method).toBe("abci_query");
    const key =
      params.path + " " + Buffer.from(params.data, "base64").toString("utf8");
    expect(replies.has(key), key).toBe(true);
    const Data = Buffer.from(JSON.stringify(replies.get(key))).toString(
      "base64",
    );
    return Response.json({
      jsonrpc: "2.0",
      id,
      result: { response: { ResponseBase: { Error: null, Data } } },
    });
  });
}

test("prints help without fetching or writing", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const output = { log: vi.fn(), error: vi.fn() };
  expect(await run(["--help"], output)).toBe(0);
  expect(await run(["generate", "--help"], output)).toBe(0);
  expect(output.log).toHaveBeenCalledWith(
    expect.stringContaining("typeglass generate"),
  );
  expect(output.error).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

test.each([
  [
    ["generate", "--realm", realm],
    /Missing required options.*--rpc.*--function.*--out/,
  ],
  [["generate", "--rpc", "x", "--rpc", "y"], /Duplicate option --rpc/],
  [["generate", "--unknown"], /Unknown option/],
  [
    [
      "generate",
      ...args("out.ts")
        .slice(1)
        .map((arg) =>
          arg === "https://rpc.example.test" ? "ftp://rpc.example.test" : arg,
        ),
    ],
    /Invalid --rpc/,
  ],
])("rejects invalid usage %j", async (input, message) => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const output = { log: vi.fn(), error: vi.fn() };
  expect(await run(input, output)).toBe(2);
  expect(output.error).toHaveBeenCalledWith(expect.stringMatching(message));
  expect(fetch).not.toHaveBeenCalled();
});

test("writes the generated client and can replace an existing file", async () => {
  stubMetadata({ "@type": "/gno.PrimitiveType", value: "1024" });
  const target = await outputFile();
  const output = { log: vi.fn(), error: vi.fn() };
  expect(await run(args(target), output)).toBe(0);
  const generated = await readFile(target, "utf8");
  expect(generated).toContain("async Read(id: bigint): Promise<Catalog>");
  expect(generated).toContain("await rpc.qevalStructured");
  await writeFile(target, "old contents");
  expect(await run(args(target), output)).toBe(0);
  expect(await readFile(target, "utf8")).toEqual(generated);
  expect(await readdir(dirname(target))).toEqual(["client.ts"]);
  expect(output.error).not.toHaveBeenCalled();
});

test("reports discovery errors without creating output", async () => {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
  const target = await outputFile();
  const output = { log: vi.fn(), error: vi.fn() };
  expect(await run(args(target), output)).toBe(1);
  expect(output.error).toHaveBeenCalledWith(
    expect.stringMatching(/Discovery failed.*\[http\].*503/),
  );
  await expect(readFile(target)).rejects.toMatchObject({ code: "ENOENT" });
});

test("shows field and parameter diagnostics and preserves existing output", async () => {
  stubMetadata({ "@type": "/gno.MapType" }, "bool");
  const target = await outputFile();
  await mkdir(dirname(target));
  await writeFile(target, "existing client");
  const output = { log: vi.fn(), error: vi.fn() };
  expect(await run(args(target), output)).toBe(1);
  expect(output.error).toHaveBeenCalledWith(
    expect.stringMatching(/Generation failed.*unsupported-type/),
  );
  expect(output.error).toHaveBeenCalledWith(
    expect.stringMatching(/Catalog > ID.*\/gno.MapType/),
  );
  expect(output.error).toHaveBeenCalledWith(
    expect.stringMatching(/Read > parameter > id.*bool/),
  );
  expect(await readFile(target, "utf8")).toBe("existing client");
});

test.each([
  ["string", "string", "string", "encodeStringArgument(id)"],
  ["int64", "int64", "bigint", "encodeInt64Argument(id)"],
])(
  "generates a %s binding from signature metadata alone",
  async (type, parameter, tsType, encoder) => {
    stubMetadataReplies(
      new Map([
        [
          "vm/qfuncs " + realm,
          [
            {
              FuncName: functionName,
              Params: [{ Name: "id", Type: parameter }],
              Results: [{ Name: ".res.0", Type: type }],
            },
          ],
        ],
      ]),
    );
    const target = await outputFile();
    const output = { log: vi.fn(), error: vi.fn() };
    expect(await run(args(target), output)).toBe(0);
    const generated = await readFile(target, "utf8");
    expect(generated).toContain(
      "async Read(id: " + tsType + "): Promise<" + tsType + ">",
    );
    expect(generated).toContain(encoder);
    expect(generated).toContain(
      "rpc.qevalScalar(expression, " + JSON.stringify(type) + ")",
    );
    expect(output.error).not.toHaveBeenCalled();
  },
);

test("gives a clear diagnostic for an unsupported number of results", async () => {
  stubMetadataReplies(
    new Map([
      [
        "vm/qfuncs " + realm,
        [
          {
            FuncName: functionName,
            Params: null,
            Results: null,
          },
        ],
      ],
    ]),
  );
  const target = await outputFile();
  const output = { log: vi.fn(), error: vi.fn() };
  expect(await run(args(target), output)).toBe(1);
  expect(output.error).toHaveBeenCalledWith(
    expect.stringMatching(/unsupported-type.*Read has 0 results.*exactly one/),
  );
  await expect(readFile(target)).rejects.toMatchObject({ code: "ENOENT" });
});
