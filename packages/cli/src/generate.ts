import { randomUUID } from "node:crypto";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs, stripVTControlCharacters } from "node:util";
import {
  ClientEmissionError,
  emitTypeScriptClient,
  OnyxClient,
  OnyxError,
  type DeclarationDiagnostic,
  type NamedResultSchema,
  type TypeScriptDeclarations,
} from "@typeglass/core";

const usage = [
  "Usage: typeglass generate --rpc <url> --realm <path> --function <name> --out <file>",
  "",
  "Generate a TypeScript client from a Gno realm's RPC metadata.",
  "Use --help to display this usage.",
].join("\n");

type Output = Pick<Console, "log" | "error">;
const options = {
  rpc: { type: "string" },
  realm: { type: "string" },
  function: { type: "string" },
  out: { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

export async function run(
  argv: readonly string[],
  output: Output = console,
): Promise<number> {
  const [command, ...args] = argv;
  if (
    command === undefined ||
    ((command === "--help" || command === "-h") && args.length === 0)
  ) {
    output.log(usage);
    return 0;
  }
  if (command !== "generate") {
    output.error("Unknown command " + JSON.stringify(command));
    output.error(usage);
    return 2;
  }

  let config: ReturnType<typeof parseGenerate>;
  try {
    config = parseGenerate(args);
  } catch (error) {
    output.error(errorText(error));
    output.error(usage);
    return 2;
  }
  if (!config) {
    output.log(usage);
    return 0;
  }

  const { client, realm, functionName, out } = config;
  let schema: NamedResultSchema;
  try {
    schema = await client.discoverNamedResult(realm, functionName);
  } catch (error) {
    output.error(
      "Discovery failed for " +
        JSON.stringify(realm + "." + functionName) +
        ": " +
        errorText(error),
    );
    return 1;
  }

  let generated: TypeScriptDeclarations;
  try {
    generated = emitTypeScriptClient(schema);
  } catch (error) {
    output.error("Generation failed: " + errorText(error));
    if (error instanceof ClientEmissionError)
      showDiagnostics(error.diagnostics, output);
    return 1;
  }
  showDiagnostics(generated.diagnostics, output);

  try {
    await writeOutput(out, generated.source);
  } catch (error) {
    output.error(
      "Could not write " + JSON.stringify(out) + ": " + errorText(error),
    );
    return 1;
  }
  output.log("Generated " + stripVTControlCharacters(out));
  return 0;
}

function parseGenerate(args: string[]) {
  const { values, tokens } = parseArgs({ args, options, tokens: true });
  if (values.help) return undefined;

  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option") continue;
    if (seen.has(token.name))
      throw new Error("Duplicate option --" + token.name);
    seen.add(token.name);
  }
  const { rpc, realm, function: functionName, out } = values;
  if (!rpc?.trim() || !realm?.trim() || !functionName?.trim() || !out?.trim()) {
    const missing = (["rpc", "realm", "function", "out"] as const).filter(
      (name) => !values[name]?.trim(),
    );
    throw new Error(
      "Missing required options: " +
        missing.map((name) => "--" + name).join(", "),
    );
  }
  let client: OnyxClient;
  try {
    client = new OnyxClient(rpc);
  } catch (error) {
    throw new Error("Invalid --rpc: " + errorText(error));
  }
  return { client, realm, functionName, out: resolve(out) };
}

function showDiagnostics(
  diagnostics: readonly DeclarationDiagnostic[],
  output: Output,
) {
  for (const { code, path, detail } of diagnostics) {
    output.error(
      "[" +
        code +
        "] " +
        JSON.stringify(path.join(" > ")) +
        ": " +
        stripVTControlCharacters(detail),
    );
  }
}

function errorText(value: unknown): string {
  const message = stripVTControlCharacters(
    value instanceof Error ? value.message : String(value),
  );
  return value instanceof OnyxError
    ? "[" + value.kind + "] " + message
    : message;
}

async function writeOutput(path: string, source: string): Promise<void> {
  const parent = dirname(path);
  await mkdir(parent, { recursive: true });
  const temporary = join(parent, ".typeglass-" + randomUUID() + ".tmp");
  const file = await open(temporary, "wx");
  try {
    try {
      await file.writeFile(source, "utf8");
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}
