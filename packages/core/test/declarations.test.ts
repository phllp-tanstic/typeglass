import ts from "typescript";
import { expect, test } from "vitest";
import {
  emitTypeScriptClient,
  emitTypeScriptDeclarations,
  type NamedResultSchema,
  type NamedTypeSchema,
  type TypeSchema,
} from "../src/index.js";

test("emits a validated async binding and rejects invalid Gno targets", () => {
  const record = definition("demo.Row", "Row", { ID: bigint });
  const input = schema(record, []);
  const { source } = emitTypeScriptClient(input);
  expect(source).toContain("async Read(id: bigint): Promise<Row>");
  expect(source).toContain(
    'const expression = "demo.Read(" + [encodeInt64Argument(id)]',
  );
  expect(source).toContain("await rpc.qevalStructured(expression, schema)");
  expect(() =>
    emitTypeScriptClient({
      ...input,
      signature: { ...input.signature, name: "Read());" },
    }),
  ).toThrow(/Invalid Gno client function/);
});

const bigint: TypeSchema = { kind: "primitive", code: "1024" };
const string: TypeSchema = { kind: "primitive", code: "16" };
const address: TypeSchema = { kind: "builtin", name: "address", base: string };
const named = (typeId: string): TypeSchema => ({ kind: "named", typeId });
const slice = (element: TypeSchema): TypeSchema => ({ kind: "slice", element });

function definition(
  typeId: string,
  name: string,
  fields: Record<string, TypeSchema>,
): NamedTypeSchema {
  return {
    typeId,
    packagePath: typeId.slice(0, typeId.lastIndexOf(".")),
    name,
    base: {
      kind: "struct",
      fields: Object.entries(fields).map(([name, type]) => ({ name, type })),
    },
  };
}

function schema(
  root: NamedTypeSchema,
  otherTypes: readonly NamedTypeSchema[],
): NamedResultSchema {
  return {
    rootTypeId: root.typeId,
    types: [root, ...otherTypes],
    signature: {
      name: "Read",
      params: [{ name: "id", type: "int64" }],
      results: [{ name: ".res.0", type: "struct{...}" }],
    },
  };
}

test("emits reachable declarations with ordered fields, resolved slices, and bigint signature types", () => {
  const member = definition("demo.Member", "Member", {
    Addr: address,
    Name: string,
  });
  const root = definition("demo.Group", "Group", {
    ID: bigint,
    Members: slice(named(member.typeId)),
    Nested: slice(slice(bigint)),
    Related: slice(named("demo.Group")),
  });
  const unused = definition("demo.Unused", "Unused", {});
  const output = emitTypeScriptDeclarations(schema(root, [unused, member]));

  expect(output.diagnostics).toEqual([]);
  expect(output.source).toBe(
    [
      "export type Group = {",
      "  ID: bigint;",
      "  Members: Member[];",
      "  Nested: bigint[][];",
      "  Related: Group[];",
      "};",
      "",
      "export type Member = {",
      "  Addr: string;",
      "  Name: string;",
      "};",
      "",
      "export declare function Read(id: bigint): Group;",
      "",
    ].join("\n"),
  );
});

test("assigns stable, valid names despite conflicts and preserves exact property keys", () => {
  const first = definition("a.Item", "Item", { A: string });
  const second = definition("z.Item", "Item", { B: string });
  const reserved = definition("demo.number", "number", {});
  const root = definition("demo.3-group", "3-group", {
    "hyphen-name": named(second.typeId),
    'with\nquote"': named(first.typeId),
    default: named(reserved.typeId),
    Étage: string,
  });
  const input = schema(root, [second, reserved, first]);
  const aliased = {
    ...input,
    signature: {
      ...input.signature,
      name: "Item",
      params: [
        { name: "await", type: "int64" },
        { name: "await", type: "string" },
      ],
    },
  };
  const output = emitTypeScriptDeclarations(aliased);

  expect(
    emitTypeScriptDeclarations({
      ...aliased,
      types: [...input.types].reverse(),
    }),
  ).toEqual(output);
  expect(output.diagnostics).toEqual([]);
  expect(output.source).toContain("export type _3_group = {");
  expect(output.source).toContain('  "hyphen-name": Item_3;');
  expect(output.source).toContain('  "with\\nquote\\"": Item_2;');
  expect(output.source).toContain("  default: _number;");
  expect(output.source).toContain("  Étage: string;");
  expect(output.source).toContain(
    "export declare function Item(_await: bigint, _await_2: string): _3_group;",
  );

  const file = "typeglass-generated.d.ts";
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2024,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile;
  host.getSourceFile = (name, languageVersion, ...args) =>
    name === file
      ? ts.createSourceFile(name, output.source, languageVersion)
      : getSourceFile(name, languageVersion, ...args);
  expect(
    ts.getPreEmitDiagnostics(ts.createProgram([file], options, host)),
  ).toEqual([]);
});

test("emits unknown and reports each unsupported or unresolved type at its location", () => {
  const root = definition("demo.Row", "Row", {
    Flags: { kind: "primitive", code: "999" },
    Lookup: { kind: "unsupported", tag: "/gno.MapType" },
    Missing: slice(named("demo.Missing")),
  });
  const input = schema(root, []);
  const { source, diagnostics } = emitTypeScriptDeclarations({
    ...input,
    signature: {
      ...input.signature,
      params: [{ name: "x", type: "[]*demo.Row" }],
    },
  });

  expect(source).toContain(
    "  Flags: unknown;\n  Lookup: unknown;\n  Missing: unknown[];",
  );
  expect(source).toContain("export declare function Read(x: unknown[]): Row;");
  expect(diagnostics).toEqual([
    {
      code: "unsupported-type",
      path: ["demo.Row", "Flags"],
      detail: "Gno primitive kind 999",
    },
    {
      code: "unsupported-type",
      path: ["demo.Row", "Lookup"],
      detail: "/gno.MapType",
    },
    {
      code: "unresolved-type",
      path: ["demo.Row", "Missing", "[]"],
      detail: "demo.Missing",
    },
    {
      code: "unsupported-type",
      path: ["Read", "parameter", "x", "[]"],
      detail: "*demo.Row",
    },
  ]);
});
