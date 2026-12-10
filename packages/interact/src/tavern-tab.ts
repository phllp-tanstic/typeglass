import {
  emitTypeScriptClient,
  encodeInt64Argument,
  OnyxError,
  type NamedResultSchema,
} from "@typeglass/core";
import { TavernRpcUnavailable, type TavernRead } from "./tavern-rpc.js";

export const tavernTabRealm =
  "gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab";

export function renderTavernTabDemo(read: TavernRead): HTMLDivElement {
  const panel = document.createElement("div");
  panel.className = "tavern-demo";
  panel.innerHTML = `
    <button type="button" class="button button-small button-outline" data-run>Run GetTab(1n)</button>
    <p role="status" data-read-status></p>
    <pre data-result hidden tabindex="0" aria-label="Tab result"></pre>
    <details>
      <summary>Generated TypeScript</summary>
      <pre hidden tabindex="0" aria-label="Generated TypeScript source"><code></code></pre>
    </details>
    <p role="status" data-source-status></p>
    <button type="button" class="button button-small button-outline" data-retry hidden>Retry generation</button>
    <button type="button" class="button button-small button-outline" data-copy disabled>Copy TypeScript</button>
    <p role="status" data-copy-status></p>
  `;
  const run = panel.querySelector<HTMLButtonElement>("[data-run]")!;
  const readStatus = panel.querySelector<HTMLElement>("[data-read-status]")!;
  const result = panel.querySelector<HTMLPreElement>("[data-result]")!;
  const sourceStatus = panel.querySelector<HTMLElement>(
    "[data-source-status]",
  )!;
  const source = panel.querySelector<HTMLElement>("details code")!;
  const retry = panel.querySelector<HTMLButtonElement>("[data-retry]")!;
  const copy = panel.querySelector<HTMLButtonElement>("[data-copy]")!;
  const copyStatus = panel.querySelector<HTMLElement>("[data-copy-status]")!;

  let schemaRequest: Promise<NamedResultSchema> | undefined;
  function getSchema(): Promise<NamedResultSchema> {
    return (schemaRequest ??= read((rpc) =>
      rpc.discoverNamedResult(tavernTabRealm, "GetTab"),
    )
      .then((schema) => {
        if (
          schema.rootTypeId !== `${tavernTabRealm}.Tab` ||
          schema.signature.params.length !== 1 ||
          schema.signature.params[0].type !== "int64"
        ) {
          throw new Error("Unexpected GetTab signature");
        }
        return schema;
      })
      .catch((error: unknown) => {
        schemaRequest = undefined;
        throw error;
      }));
  }

  async function prepareSource(): Promise<void> {
    retry.hidden = true;
    sourceStatus.textContent = "Generating TypeScript…";
    try {
      source.textContent = emitTypeScriptClient(await getSchema()).source;
      source.closest("pre")!.hidden = false;
      sourceStatus.textContent = "";
      copy.disabled = false;
    } catch (error: unknown) {
      sourceStatus.textContent =
        error instanceof TavernRpcUnavailable
          ? error.message
          : "TypeScript could not be generated.";
      retry.hidden = false;
    }
  }

  retry.addEventListener("click", () => void prepareSource());
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(source.textContent ?? "");
      copyStatus.textContent = "TypeScript copied.";
    } catch {
      panel.querySelector("details")!.open = true;
      copyStatus.textContent =
        "Could not copy. Select the TypeScript to copy it.";
    }
  });
  run.addEventListener("click", async () => {
    run.disabled = true;
    result.hidden = true;
    readStatus.textContent = "Reading the tab from Onyx…";
    try {
      const schema = await getSchema();
      const expression = `${tavernTabRealm}.GetTab(${encodeInt64Argument(1n)})`;
      const tab = await read((rpc) => rpc.qevalStructured(expression, schema));
      result.textContent = JSON.stringify(
        tab.value,
        (_key, value: unknown) =>
          typeof value === "bigint" ? `${value}n` : value,
        2,
      );
      result.hidden = false;
      readStatus.textContent = `Block ${tab.height}. Bigints are shown as strings ending in n.`;
    } catch (error: unknown) {
      readStatus.textContent =
        error instanceof OnyxError && error.kind === "unstable-height"
          ? "Onyx advanced during the read. Try again."
          : error instanceof TavernRpcUnavailable
            ? `${error.message} Try again.`
            : "The tab could not be read. Try again.";
    } finally {
      run.disabled = false;
    }
  });

  void prepareSource();
  return panel;
}
