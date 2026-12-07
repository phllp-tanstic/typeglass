import { OnyxError } from "./errors.js";
import type { ResultSchema } from "./index.js";
import {
  gnoIdentifier,
  packagePathPattern,
  type TypeSchema,
} from "./named-types.js";

export interface DeclarationDiagnostic {
  readonly code: "unsupported-type" | "unresolved-type" | "duplicate-field";
  readonly path: readonly string[];
  readonly detail: string;
}

export interface TypeScriptDeclarations {
  readonly source: string;
  readonly diagnostics: readonly DeclarationDiagnostic[];
}

export class ClientEmissionError extends OnyxError {
  constructor(readonly diagnostics: readonly DeclarationDiagnostic[]) {
    super(
      "unsupported-type",
      "Client generation requires string or int64 parameters and a supported result schema",
      { cause: diagnostics },
    );
    this.name = "ClientEmissionError";
  }
}

const primitives = [
  { code: "4", gno: "bool", ts: "boolean" },
  { code: "16", gno: "string", ts: "string" },
  { code: "1024", gno: "int64", ts: "bigint" },
] as const;
const primitiveTypes = new Map<string, string>(
  primitives.map(({ code, ts }) => [code, ts]),
);
const parameterCodes = new Map<string, string>(
  primitives.map(({ gno, code }) => [gno, code]),
);
const argumentEncoders = new Map([
  ["int64", "encodeInt64Argument"],
  ["string", "encodeStringArgument"],
]);

const identifier = /^[$_\p{ID_Start}][$\p{ID_Continue}]*$/u;
const reserved = new Set(
  (
    "abstract any arguments as asserts async await bigint boolean break case catch class const " +
    "constructor continue debugger declare default delete do else enum eval export extends false " +
    "finally for from function get global if implements import in infer instanceof interface " +
    "intrinsic is keyof let module namespace never new null number object of out override package " +
    "private protected public readonly require return satisfies set static string super switch " +
    "symbol this throw true try type typeof undefined unique unknown using var void while with yield"
  ).split(" "),
);

/** Emit an ambient module from a named result schema and report lossy mappings. */
export function emitTypeScriptDeclarations(
  schema: ResultSchema,
): TypeScriptDeclarations {
  return emit(schema, "declarations");
}

/** Generate an async client for a supported scalar or named result. */
export function emitTypeScriptClient(
  schema: ResultSchema,
): TypeScriptDeclarations {
  return emit(schema, "client");
}

function emit(
  schema: ResultSchema,
  output: "declarations" | "client",
): TypeScriptDeclarations {
  const diagnostics: DeclarationDiagnostic[] = [];
  const named = "rootTypeId" in schema;
  const definitions = new Map(
    (named ? schema.types : []).map((type) => [type.typeId, type]),
  );
  const reachable = new Set<string>();
  const root: TypeSchema = named
    ? { kind: "named", typeId: schema.rootTypeId }
    : parameterType(schema.scalarType);
  const params = schema.signature.params.map(({ type }) => parameterType(type));
  visit(root);
  params.forEach(visit);

  const names = new Map<string, string>();
  const exportNames = new Set(
    output === "client"
      ? [
          "createClient",
          ...argumentEncoders.values(),
          "NamedResultSchema",
          "OnyxClient",
          "Promise",
          "schema",
        ]
      : [],
  );
  const functionName = allocateName(schema.signature.name, exportNames);
  const rootFirst = [...reachable].sort();
  if (named) {
    const rootIndex = rootFirst.indexOf(schema.rootTypeId);
    rootFirst.splice(rootIndex, 1);
    rootFirst.unshift(schema.rootTypeId);
  }
  for (const id of rootFirst) {
    const definition = definitions.get(id);
    if (definition) names.set(id, allocateName(definition.name, exportNames));
  }

  const declarations: string[] = [];
  for (const [id, name] of names) {
    const definition = definitions.get(id)!;
    declarations.push(
      "export type " + name + " = " + render(definition.base, [id], "") + ";",
    );
  }
  const parameterNames = new Set(
    output === "client"
      ? ["rpc", "schema", "result", "expression", ...argumentEncoders.values()]
      : [],
  );
  const encoderImports = new Set<string>();
  const args: string[] = [];
  const parameters = schema.signature.params.map(
    ({ name, type: gnoType }, index) => {
      const binding = allocateName(name || "arg" + (index + 1), parameterNames);
      const path = [schema.signature.name, "parameter", binding];
      if (output === "client") {
        const encoder = argumentEncoders.get(gnoType);
        if (!encoder) {
          return (
            binding +
            ": " +
            unknown(
              "unsupported-type",
              path,
              "Gno parameter type " +
                gnoType +
                " cannot be encoded; expected string or int64",
            )
          );
        }
        encoderImports.add(encoder);
        args.push(encoder + "(" + binding + ")");
      }
      return binding + ": " + render(params[index], path, "");
    },
  );
  const result = render(root, [schema.signature.name, "result"], "");
  const signature = functionName + "(" + parameters.join(", ") + ")";
  if (output === "declarations") {
    declarations.push(
      "export declare function " + signature + ": " + result + ";",
    );
  } else {
    const realmPath = named
      ? definitions.get(schema.rootTypeId)?.packagePath
      : schema.realmPath;
    if (
      !realmPath ||
      !packagePathPattern.test(realmPath) ||
      !gnoIdentifier.test(schema.signature.name)
    ) {
      throw new OnyxError(
        "invalid-response",
        "Invalid Gno client function or package identity",
      );
    }
    if (diagnostics.length) throw new ClientEmissionError(diagnostics);
    const target = quote(realmPath + "." + schema.signature.name + "(");
    const imports = [...encoderImports, "type OnyxClient"];
    if (named) {
      imports.push("type NamedResultSchema");
      const embeddedSchema = {
        signature: schema.signature,
        rootTypeId: schema.rootTypeId,
        types: [...names.keys()].map((id) => definitions.get(id)),
      };
      declarations.push(
        "const schema: NamedResultSchema = " +
          JSON.stringify(embeddedSchema, null, 2) +
          ";",
      );
    }
    declarations.unshift(
      "import { " + imports.join(", ") + ' } from "@typeglass/core";',
    );
    const body = named
      ? [
          "      const result = await rpc.qevalStructured(expression, schema);",
          "      // The shared decoder validated the value against the schema used to emit this type.",
          "      return result.value as " + result + ";",
        ]
      : [
          "      return rpc.qevalScalar(expression, " +
            quote(schema.scalarType) +
            ");",
        ];
    declarations.push(
      [
        "export function createClient(rpc: OnyxClient) {",
        "  return {",
        "    async " + signature + ": Promise<" + result + "> {",
        "      const expression = " +
          target +
          " + [" +
          args.join(", ") +
          '].join(", ") + ")";',
        ...body,
        "    },",
        "  };",
        "}",
      ].join("\n"),
    );
  }
  return { source: declarations.join("\n\n") + "\n", diagnostics };

  function parameterType(source: string): TypeSchema {
    const elementName = source.replace(/^(?:\[\])+/, "");
    const dimensions = (source.length - elementName.length) / 2;
    if (dimensions > 32) return { kind: "unsupported", tag: source };
    const code = parameterCodes.get(elementName);
    let type: TypeSchema;
    if (code) type = { kind: "primitive", code };
    else if (definitions.has(elementName))
      type = { kind: "named", typeId: elementName };
    else type = { kind: "unsupported", tag: elementName };
    for (let i = 0; i < dimensions; i++)
      type = { kind: "slice", element: type };
    return type;
  }

  function visit(type: TypeSchema): void {
    switch (type.kind) {
      case "named": {
        if (reachable.has(type.typeId)) return;
        reachable.add(type.typeId);
        const definition = definitions.get(type.typeId);
        if (definition) visit(definition.base);
        break;
      }
      case "slice":
        visit(type.element);
        break;
      case "builtin":
        visit(type.base);
        break;
      case "struct":
        for (const field of type.fields) visit(field.type);
        break;
    }
  }

  function render(
    type: TypeSchema,
    path: readonly string[],
    indent: string,
  ): string {
    switch (type.kind) {
      case "primitive":
        return (
          primitiveTypes.get(type.code) ??
          unknown("unsupported-type", path, "Gno primitive kind " + type.code)
        );
      case "named":
        return (
          names.get(type.typeId) ??
          unknown("unresolved-type", path, type.typeId)
        );
      case "unsupported":
        return unknown("unsupported-type", path, type.tag);
      case "builtin":
        return render(type.base, path, indent);
      case "slice":
        return render(type.element, [...path, "[]"], indent) + "[]";
      case "struct": {
        if (!type.fields.length) return "{}";
        const counts = new Map<string, number>();
        for (const { name } of type.fields)
          counts.set(name, (counts.get(name) ?? 0) + 1);
        const lines: string[] = [];
        const fieldIndent = indent + "  ";
        for (const { name, type: fieldType } of type.fields) {
          const count = counts.get(name);
          if (count === undefined) continue;
          counts.delete(name);
          const fieldPath = [...path, name];
          const value =
            count === 1
              ? render(fieldType, fieldPath, fieldIndent)
              : unknown(
                  "duplicate-field",
                  fieldPath,
                  "Multiple fields named " + name,
                );
          lines.push(fieldIndent + propertyName(name) + ": " + value + ";");
        }
        return "{\n" + lines.join("\n") + "\n" + indent + "}";
      }
    }
  }

  function unknown(
    code: DeclarationDiagnostic["code"],
    path: readonly string[],
    detail: string,
  ): string {
    diagnostics.push({ code, path, detail });
    return "unknown";
  }
}

function allocateName(source: string, used: Set<string>): string {
  let base = source.replace(/[^$\p{ID_Continue}]/gu, "_");
  if (!identifier.test(base) || reserved.has(base)) base = "_" + base;
  let name = base;
  for (let suffix = 2; used.has(name); suffix++) name = base + "_" + suffix;
  used.add(name);
  return name;
}

function propertyName(name: string): string {
  if (identifier.test(name)) return name;
  return quote(name);
}

function quote(value: string): string {
  return JSON.stringify(value)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
