import type { NamedResultSchema, TypeSchema } from "./named-types.js";

export interface DeclarationDiagnostic {
  readonly code: "unsupported-type" | "unresolved-type" | "duplicate-field";
  readonly path: readonly string[];
  readonly detail: string;
}

export interface TypeScriptDeclarations {
  readonly source: string;
  readonly diagnostics: readonly DeclarationDiagnostic[];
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
  schema: NamedResultSchema,
): TypeScriptDeclarations {
  const diagnostics: DeclarationDiagnostic[] = [];
  const definitions = new Map(schema.types.map((type) => [type.typeId, type]));
  const reachable = new Set<string>();
  const root: TypeSchema = { kind: "named", typeId: schema.rootTypeId };
  const params = schema.signature.params.map(({ type }) => parameterType(type));
  visit(root);
  params.forEach(visit);

  const names = new Map<string, string>();
  const exportNames = new Set<string>();
  const functionName = allocateName(schema.signature.name, exportNames);
  const ids = [...reachable].sort();
  const rootFirst = ids.filter((id) => id !== schema.rootTypeId);
  if (reachable.has(schema.rootTypeId)) rootFirst.unshift(schema.rootTypeId);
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
  const parameterNames = new Set<string>();
  const parameters = schema.signature.params.map(({ name }, index) => {
    const binding = allocateName(name || "arg" + (index + 1), parameterNames);
    const type = render(
      params[index],
      [schema.signature.name, "parameter", binding],
      "",
    );
    return binding + ": " + type;
  });
  const result = render(root, [schema.signature.name, "result"], "");
  declarations.push(
    "export declare function " +
      functionName +
      "(" +
      parameters.join(", ") +
      "): " +
      result +
      ";",
  );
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
  return JSON.stringify(name)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
