import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const requireFromRepo = createRequire(join(repo, "package.json"));
const requireFromVitest = createRequire(
  requireFromRepo.resolve("vitest/package.json"),
);
const { createServer } = await import(
  pathToFileURL(requireFromVitest.resolve("vite"))
);
const playwrightPath = process.argv[2];
if (!playwrightPath)
  throw new Error("Pass the path to an installed playwright-core package");
const { chromium } = createRequire(import.meta.url)(resolve(playwrightPath));

const rpc = "https://rpc.onyx.testnets.gno.land:443";
const realm = "gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab";
const buildDirectory = await realpath(join(repo, "packages/react/dist"));
const scratch = await mkdtemp(join(buildDirectory, "browser-"));
const targets = {
  "@typeglass/core": join(repo, "packages/core/dist/index.js"),
  "@typeglass/react": join(repo, "packages/react/dist/index.js"),
};

let server;
let browser;
try {
  node([
    join(repo, "packages/cli/dist/bin.js"),
    "generate",
    "--rpc",
    rpc,
    "--realm",
    realm,
    "--function",
    "GetTab",
    "--out",
    join(scratch, "tavern-tab.ts"),
  ]);
  await writeFile(
    join(scratch, "index.html"),
    '<!doctype html><title>Typeglass browser smoke</title><div id="root"></div><script type="module" src="/app.tsx"></script>',
  );
  await writeFile(join(scratch, "app.tsx"), appSource());
  await writeFile(
    join(scratch, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        target: "ES2024",
        module: "NodeNext",
        jsx: "react-jsx",
        types: [],
        paths: Object.fromEntries(
          Object.entries(targets).map(([name, path]) => [
            name,
            [path.replace(/\.js$/, ".d.ts")],
          ]),
        ),
      },
      files: ["app.tsx"],
    }),
  );
  const tsc = requireFromRepo.resolve("typescript/bin/tsc");
  node([tsc, "--project", "tsconfig.json"]);
  const bad = join(scratch, "bad.ts");
  await writeFile(
    bad,
    'import { useRealmRead } from "@typeglass/react";\nimport { createClient } from "./tavern-tab.js";\nexport function Bad(client: ReturnType<typeof createClient>) { return useRealmRead(client.GetTab, 1); }\n',
  );
  const config = {
    extends: "./tsconfig.json",
    files: ["bad.ts"],
  };
  await writeFile(join(scratch, "tsconfig.bad.json"), JSON.stringify(config));
  const invalid = node([tsc, "--project", "tsconfig.bad.json"], false);
  assert.equal(invalid.status, 2);
  assert.match(
    invalid.stdout,
    /TS2345:[\s\S]*Type 'number' is not assignable to type 'bigint'/,
  );
  console.log(invalid.stdout.trim());

  server = await createServer({
    configFile: false,
    root: scratch,
    resolve: { alias: targets, dedupe: ["react", "react-dom"] },
    server: { host: "127.0.0.1", fs: { allow: [repo] } },
  });
  await server.listen(0);
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage();
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  const address = server.httpServer.address();
  const origin = "http://127.0.0.1:" + address.port;
  try {
    await page.goto(origin);
    const settled = page.locator(
      '[data-status="error"], [data-status="success"]',
    );
    await settled.waitFor({ timeout: 45_000 });
    assert.match(await settled.innerText(), /unstable-height/);
    const failure = await page.getByRole("alert").innerText();
    const refetch = page.getByRole("button", { name: "Refetch" });
    let attempt = 0;
    for (; attempt < 5; attempt++) {
      await refetch.click();
      await page.getByRole("status").waitFor({ timeout: 5_000 });
      await settled.waitFor({ timeout: 45_000 });
      if (
        await page.getByRole("heading", { name: "Gnome Tavern Demo" }).count()
      )
        break;
      assert.match(await settled.innerText(), /unstable-height/);
    }
    await page.getByRole("heading", { name: "Gnome Tavern Demo" }).waitFor();
    assert.deepEqual(await page.getByRole("listitem").allTextContents(), [
      "(unnamed) g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0",
      "Bob g1s2m34xvdk5nngls3kxncr9vt52qdylwqcncqpw",
    ]);
    assert.equal(
      await page.locator("[data-tab-id]").getAttribute("data-tab-id"),
      "bigint:1",
    );
    console.log(
      "browser=Edge " + browser.version() + " origin=" + origin + " rpc=direct",
    );
    console.log("surfaced=" + failure + " manualRefetches=" + (attempt + 1));
    console.log(await page.locator("article").innerText());
    console.log("observedUtc=" + new Date().toISOString());
  } catch (error) {
    console.error(consoleErrors.join("\n"));
    throw error;
  }
} finally {
  await browser?.close();
  await server?.close();
  const resolved = await realpath(scratch);
  assert.equal(dirname(resolved), buildDirectory);
  assert.ok(basename(resolved).startsWith("browser-"));
  await rm(resolved, { recursive: true, force: true });
}

function node(args, expectSuccess = true) {
  const result = spawnSync(process.execPath, args, {
    cwd: scratch,
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  if (expectSuccess)
    assert.equal(result.status, 0, result.stdout + result.stderr);
  return result;
}

function appSource() {
  return [
    'import { createRoot } from "react-dom/client";',
    'import { OnyxClient, OnyxError } from "@typeglass/core";',
    'import { useRealmRead } from "@typeglass/react";',
    'import { createClient } from "./tavern-tab.js";',
    "const rpc = " + JSON.stringify(rpc) + ";",
    "const nativeFetch = globalThis.fetch;",
    "let induceBlockChange = true;",
    "let infoCount = 0;",
    "globalThis.fetch = async (url, init) => {",
    "  const response = await nativeFetch(url, init);",
    '  const method = typeof init?.body === "string" && JSON.parse(init.body).method;',
    '  if (!induceBlockChange || method !== "abci_info" || ++infoCount % 2) return response;',
    "  const reply = await response.json();",
    '  reply.result.response.LastBlockAppHash += "-browser-test-block-change";',
    "  return Response.json(reply, { status: response.status });",
    "};",
    "const client = createClient(new OnyxClient(rpc));",
    "function App() {",
    "  const read = useRealmRead(client.GetTab, 1n);",
    "  return <main>",
    '    <button type="button" onClick={() => { induceBlockChange = false; read.refetch(); }}>Refetch</button>',
    '    {read.status === "loading" && <p role="status">Loading tab</p>}',
    '    {read.status === "error" && <p role="alert" data-status="error">',
    '      {read.error instanceof OnyxError ? read.error.kind + ": " + read.error.message : String(read.error)}',
    "    </p>}",
    '    {read.status === "success" && <article data-status="success" data-tab-id={typeof read.data.ID + ":" + read.data.ID}>',
    "      <h1>{read.data.Name}</h1>",
    '      <ul>{read.data.Members.map(({ Addr, Name }) => <li key={Addr}>{Name || "(unnamed)"} {Addr}</li>)}</ul>',
    "    </article>}",
    "  </main>;",
    "}",
    'const root = document.querySelector("#root");',
    'if (!root) throw new Error("Missing browser smoke root");',
    "createRoot(root).render(<App />);",
  ].join("\n");
}
