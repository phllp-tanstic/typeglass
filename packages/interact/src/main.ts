import {
  OnyxClient,
  type FunctionSignature,
  type SignatureField,
} from "@typeglass/core";
import {
  catalog,
  isRealmPath,
  onyxRpc,
  readManifest,
  readPage,
  type Manifest,
} from "./catalog.js";
import { renderTavernTabDemo, tavernTabRealm } from "./tavern-tab.js";
import {
  createTavernReader,
  TavernRpcUnavailable,
  type TavernRead,
} from "./tavern-rpc.js";
import "@fontsource-variable/inter";
import "./site.css";
import "./style.css";

const precisionRealm =
  "gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification";
const client = new OnyxClient(onyxRpc);
const readTavern = createTavernReader(client);
const readPrimary: TavernRead = (operation) => operation(client);
const realms = document.querySelector<HTMLUListElement>("#realms")!;
const catalogStatus =
  document.querySelector<HTMLParagraphElement>("#catalog-status")!;
const more = document.querySelector<HTMLButtonElement>("#more")!;
const realmHeading =
  document.querySelector<HTMLHeadingElement>("#realm-heading")!;
const realmPath = document.querySelector<HTMLParagraphElement>("#realm-path")!;
const manifestPanel = document.querySelector<HTMLDivElement>("#manifest")!;
const functions = document.querySelector<HTMLUListElement>("#functions")!;
const functionsStatus =
  document.querySelector<HTMLParagraphElement>("#functions-status")!;

const lookupForm = document.querySelector<HTMLFormElement>("#realm-form")!;
const realmInput = document.querySelector<HTMLInputElement>("#realm-input")!;
const lookupButton =
  document.querySelector<HTMLButtonElement>("#lookup-button")!;
const lookupStatus =
  document.querySelector<HTMLParagraphElement>("#lookup-status")!;
const copyPath = document.querySelector<HTMLButtonElement>("#copy-path")!;
const copyStatus =
  document.querySelector<HTMLParagraphElement>("#copy-status")!;
const functionFilter =
  document.querySelector<HTMLInputElement>("#function-filter")!;

function element<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  text: string,
): HTMLElementTagNameMap[Tag] {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function formatField({ name, type }: SignatureField): string {
  if (
    name === "cur" &&
    type.startsWith("interface {") &&
    type.includes("IsUserCall func() bool")
  ) {
    return "cur: realm";
  }
  return name ? `${name}: ${type}` : type;
}

function showManifest(manifest: Manifest | null): void {
  if (manifest === null) {
    manifestPanel.replaceChildren(
      element("p", "No published registry manifest."),
    );
    return;
  }

  const publisher = element("p", `Publisher: ${manifest.publisher}`);
  publisher.className = "path";
  manifestPanel.replaceChildren(element("p", manifest.description), publisher);
  if (manifest.riskFlags.length) {
    manifestPanel.append(
      element("p", `Realm flags: ${manifest.riskFlags.join(", ")}`),
    );
  }
}

function renderSignature(
  path: string,
  signature: FunctionSignature,
  manifest: Manifest | null,
): HTMLLIElement {
  const { name, params, results } = signature;
  const argumentsText = params.map(formatField).join(", ");
  const resultText = results.map(({ type }) => type).join(", ");
  const item = document.createElement("li");
  item.dataset.functionName = name.toLowerCase();
  const code = element(
    "code",
    `${name}(${argumentsText})${resultText ? ` → ${resultText}` : ""}`,
  );
  if (
    path === precisionRealm &&
    name === "PrecisionSample" &&
    params.length === 0 &&
    results.length === 1 &&
    results[0].type === "int64"
  ) {
    const row = document.createElement("div");
    row.className = "precision-read";
    const button = element("button", "Run read");
    button.className = "button button-small button-outline";
    button.type = "button";
    const status = document.createElement("output");
    status.className = "precision-read-status";
    button.addEventListener("click", async () => {
      button.disabled = true;
      status.textContent = "Reading from Onyx…";
      try {
        const value = await client.qevalScalar(
          `${precisionRealm}.PrecisionSample()`,
          "int64",
        );
        status.replaceChildren(element("code", `${value}n (bigint)`));
      } catch {
        status.textContent = "The read failed. Try again.";
      } finally {
        button.disabled = false;
      }
    });
    row.append(code, button);
    item.append(row, status);
  } else {
    item.append(code);
  }
  if (
    path === tavernTabRealm &&
    name === "GetTab" &&
    params.length === 1 &&
    params[0].type === "int64" &&
    results.length === 1
  ) {
    item.append(renderTavernTabDemo(readTavern));
  }
  const description = manifest?.descriptions.find(
    (entry) => entry.target === name,
  );
  const flags = manifest?.functionRiskFlags.find(
    (entry) => entry.target === name,
  );
  if (description) item.append(element("p", description.description));
  if (flags) {
    const status = element("p", `Function flags: ${flags.flags.join(", ")}`);
    status.className = "function-flags";
    item.append(status);
  }

  for (const param of params) {
    const target = `${name}.${param.name}`;
    const help = manifest?.descriptions.find(
      (entry) => entry.target === target,
    );
    const widget = manifest?.suggestedWidgets.find(
      (entry) => entry.target === target,
    );
    const unit = manifest?.units.find((entry) => entry.target === target);
    const notes = [
      help?.description,
      widget && `Widget: ${widget.widget}`,
      unit && `Unit: ${unit.unit}`,
    ].filter(Boolean);
    if (notes.length)
      item.append(element("p", `${param.name} · ${notes.join(" · ")}`));
  }
  return item;
}

let selection = 0;
async function selectRealm(
  title: string,
  path: string,
  button: HTMLButtonElement,
): Promise<void> {
  const request = ++selection;
  realms
    .querySelector("[aria-pressed=true]")
    ?.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-pressed", "true");
  realmHeading.textContent = title;
  realmPath.textContent = path;
  copyPath.disabled = false;
  copyStatus.textContent = "";
  functionFilter.value = "";
  functionFilter.disabled = true;
  functions.replaceChildren();
  manifestPanel.replaceChildren(element("p", "Checking registry…"));
  functionsStatus.textContent = "Loading public functions…";

  const read = path === tavernTabRealm ? readTavern : readPrimary;
  const [metadata, signatures] = await Promise.allSettled([
    read((rpc) => readManifest(rpc, path)),
    read((rpc) => rpc.qfuncs(path)),
  ]);
  if (request !== selection) return;

  if (metadata.status === "fulfilled") {
    showManifest(metadata.value);
  } else {
    manifestPanel.replaceChildren(
      element("p", "Registry metadata could not be verified."),
    );
  }
  if (signatures.status === "fulfilled") {
    const manifest = metadata.status === "fulfilled" ? metadata.value : null;
    functions.replaceChildren(
      ...signatures.value.map((signature) =>
        renderSignature(path, signature, manifest),
      ),
    );
    functionFilter.disabled = signatures.value.length === 0;
    functionsStatus.textContent = signatures.value.length
      ? ""
      : "This realm has no public functions.";
  } else {
    functionsStatus.textContent =
      signatures.reason instanceof TavernRpcUnavailable
        ? `${signatures.reason.message} Select Tavern Tab to retry.`
        : "Public functions could not be loaded.";
  }
}

const realmButtons = new Map<string, HTMLButtonElement>();

function addRealm(
  title: string,
  path: string,
  description?: string,
): HTMLButtonElement {
  const row = document.createElement("li");
  const button = element("button", title);
  button.type = "button";
  button.setAttribute("aria-pressed", "false");
  button.addEventListener("click", () => void selectRealm(title, path, button));
  row.append(button);
  if (description) row.append(element("p", description));
  realms.append(row);
  realmButtons.set(path, button);
  return button;
}

let cursor: string | null = null;
const loadedRealms = new Set<string>();
const usedCursors = new Set<string>();

async function loadPage(): Promise<void> {
  more.disabled = true;
  catalogStatus.textContent = "Loading catalog…";
  try {
    const page = await readPage(client, cursor);
    if (page.next !== null && usedCursors.has(page.next))
      throw new Error("Repeated catalog cursor");
    for (const entry of page.entries) {
      if (loadedRealms.has(entry.realm)) continue;
      loadedRealms.add(entry.realm);
      const existing = realmButtons.get(entry.realm);
      if (existing) {
        existing.parentElement?.append(element("p", entry.description));
      } else {
        addRealm(realmTitle(entry.realm), entry.realm, entry.description);
      }
    }
    cursor = page.next;
    if (cursor !== null) usedCursors.add(cursor);
    catalogStatus.textContent =
      cursor === null
        ? loadedRealms.size
          ? "All catalog entries loaded."
          : "The catalog is empty."
        : "";
    more.hidden = cursor === null;
    more.textContent = "Load more realms";
  } catch {
    catalogStatus.textContent = "The catalog page could not be loaded.";
    more.hidden = false;
    more.textContent = "Retry catalog";
  } finally {
    more.disabled = false;
  }
}

function realmTitle(path: string): string {
  const parts = path.split("/");
  const name = parts.at(-1)!;
  return /^v\d+$/.test(name) ? `${parts.at(-2)} / ${name}` : name;
}

lookupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (lookupButton.disabled) return;
  const path = realmInput.value.trim();
  if (!isRealmPath(path)) {
    lookupStatus.textContent = "Enter a full gno.land/r/ realm path.";
    return;
  }
  const existing = realmButtons.get(path);
  if (existing) {
    lookupStatus.textContent = "";
    existing.click();
    return;
  }
  lookupStatus.textContent = "Checking realm on Onyx…";
  lookupButton.disabled = true;
  const request = selection;
  try {
    const read = path === tavernTabRealm ? readTavern : readPrimary;
    const live = await read((rpc) => rpc.isRealmLive(path));
    if (realmInput.value.trim() !== path) return;
    if (!live) {
      lookupStatus.textContent = "This realm is not live on Onyx.";
      return;
    }
    const button = realmButtons.get(path) ?? addRealm(realmTitle(path), path);
    lookupStatus.textContent = "";
    if (selection === request) button.click();
  } catch {
    if (realmInput.value.trim() === path) {
      lookupStatus.textContent =
        "The realm status could not be checked. Try again.";
    }
  } finally {
    lookupButton.disabled = false;
  }
});

realmInput.addEventListener("input", () => {
  lookupStatus.textContent = "";
});

copyPath.addEventListener("click", async () => {
  const request = selection;
  try {
    await navigator.clipboard.writeText(realmPath.textContent ?? "");
    if (selection === request) copyStatus.textContent = "Realm path copied.";
  } catch {
    if (selection === request)
      copyStatus.textContent = "Select the realm path to copy it.";
  }
});

functionFilter.addEventListener("input", () => {
  const term = functionFilter.value.trim().toLowerCase();
  let visible = 0;
  for (const row of functions.querySelectorAll("li")) {
    row.hidden = !row.dataset.functionName?.includes(term);
    if (!row.hidden) visible++;
  }
  functionsStatus.textContent = visible ? "" : "No matching functions.";
});

more.addEventListener("click", () => void loadPage());
const catalogButton = addRealm("Catalog realm", catalog);
const demo = new URLSearchParams(window.location.search).get("demo");
if (demo === "precision") {
  addRealm("Precision verification", precisionRealm).click();
} else if (demo === "tavern-tab") {
  addRealm("Tavern Tab", tavernTabRealm).click();
} else {
  catalogButton.click();
}
void loadPage();
