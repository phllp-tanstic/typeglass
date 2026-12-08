# Typeglass

Typeglass aims to generate typed TypeScript clients and React hooks from
Gno.land realms.

The `@typeglass/core` workspace package discovers public Gno functions and
reads inline strings and signed `int64` values from an Onyx RPC endpoint.

```ts
import { OnyxClient } from "@typeglass/core";

const client = new OnyxClient("https://rpc.onyx.testnets.gno.land:443");
const realm = "gno.land/r/gnoland/wugnot";

const signatures = await client.qfuncs(realm);
const [supply] = await client.qeval(`${realm}.TotalSupply()`);
```

`qeval` returns scalar results in order, with each `int64` represented as a
`bigint`. RPC requests default to a 20-second timeout. Query failures expose an
`OnyxError.kind` for handling by the caller.

[Build and replay the live Onyx smoke](docs/verification/onyx-signatures-and-typed-reads.md#built-core-smoke).

Use `client.discoverNamedResult(realmPath, functionName)` to resolve the schema
of a function with a single locally declared struct result using RPC metadata
alone. It returns the signature, the root type ID, and named definitions with
field types linked by ID. [Replay named-type discovery on Onyx](docs/verification/onyx-type-discovery.md#built-core-smoke).

Pass the result to `emitTypeScriptDeclarations(schema)` to generate `.d.ts`
source and diagnostics for unsupported types. [Generate and compile declarations from Onyx metadata](docs/verification/onyx-type-discovery.md#typescript-declaration-generation).

## Interact with the Onyx catalog

[Typeglass Interact](packages/interact/README.md) lists realms from the live
catalog, discovers public functions, and shows publisher metadata from the
manifest registry.

## Generate a client with the CLI

`typeglass generate --rpc <url> --realm <path> --function <name> --out <file>`
generates a callable TypeScript client from RPC metadata. Use `typeglass --help`
for usage. Generate functions with a single `string`, `int64`, or supported
locally declared struct result and `string` or `int64` parameters. The CLI
prints unsupported-type diagnostics to stderr and exits nonzero on failure.
It replaces the output only after generation succeeds.

### Windows quickstart from local packages

Run these commands from the repository root in PowerShell with the pinned
Node and pnpm versions on PATH. The replay packs the built workspace packages,
installs them offline in a fresh project, and runs the installed CLI against
Onyx. It compiles all three generated bindings in strict mode and runs the
Typeglass precision read, wugnot Render, and the full Tavern Tab read.

```powershell
$ErrorActionPreference = 'Stop'
pnpm.cmd install --frozen-lockfile
if ($LASTEXITCODE) { throw 'Workspace install failed' }
pnpm.cmd build
if ($LASTEXITCODE) { throw 'Workspace build failed' }

$repo = (Get-Location).Path
$tsc = Join-Path $repo 'node_modules/typescript/bin/tsc'
$scratch = Join-Path $env:TEMP ('typeglass-consumer-' + [guid]::NewGuid())
$artifacts = Join-Path $scratch 'packages'
$consumer = Join-Path $scratch 'consumer'
$cache = Join-Path $scratch 'npm-cache'
New-Item -ItemType Directory -Path $artifacts, $consumer | Out-Null

pnpm.cmd -C packages/core pack --pack-destination $artifacts
if ($LASTEXITCODE) { throw 'Core pack failed' }
pnpm.cmd -C packages/cli pack --pack-destination $artifacts
if ($LASTEXITCODE) { throw 'CLI pack failed' }
$core = Join-Path $artifacts 'typeglass-core-0.0.0.tgz'
$cli = Join-Path $artifacts 'typeglass-cli-0.0.0.tgz'

Push-Location $consumer
try {
  '{"name":"typeglass-consumer","version":"0.0.0","private":true,"type":"module"}' |
    Set-Content -LiteralPath package.json -Encoding utf8

  npm.cmd install --offline --ignore-scripts --no-audit --no-fund --cache $cache $core $cli
  if ($LASTEXITCODE) { throw 'Consumer install failed' }

  $env:TYPEGLASS_RPC_URL = 'https://rpc.onyx.testnets.gno.land:443'
  & .\node_modules\.bin\typeglass.cmd --help
  if ($LASTEXITCODE) { throw 'CLI help failed' }
  $bindings = @(
    @{ Realm = 'gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification'; Name = 'PrecisionSample'; File = 'src/precision.ts' }
    @{ Realm = 'gno.land/r/gnoland/wugnot'; Name = 'Render'; File = 'src/wugnot.ts' }
    @{ Realm = 'gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab'; Name = 'GetTab'; File = 'src/tavern-tab.ts' }
  )
  foreach ($binding in $bindings) {
    & .\node_modules\.bin\typeglass.cmd generate --rpc $env:TYPEGLASS_RPC_URL --realm $binding.Realm --function $binding.Name --out $binding.File
    if ($LASTEXITCODE) { throw "CLI generation failed for $($binding.Name)" }
  }

  @'
import { OnyxClient } from "@typeglass/core";
import { createClient as createPrecisionClient } from "./precision.js";
import { createClient as createWugnotClient } from "./wugnot.js";
import { createClient, type Tab } from "./tavern-tab.js";

export async function readScalars(rpcUrl: string): Promise<{ precision: bigint; balance: string }> {
  const rpc = new OnyxClient(rpcUrl);
  return {
    precision: await createPrecisionClient(rpc).PrecisionSample(),
    balance: await createWugnotClient(rpc).Render("balance/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6"),
  };
}

export async function readTab(rpcUrl: string): Promise<Tab> {
  const client = createClient(new OnyxClient(rpcUrl));
  return await client.GetTab(1n);
}
'@ | Set-Content -LiteralPath src/smoke.ts -Encoding utf8

  node $tsc --strict --target ES2024 --module NodeNext --rootDir src --outDir dist src/smoke.ts
  if ($LASTEXITCODE) { throw 'Strict consumer compilation failed' }

  @'
import assert from "node:assert/strict";
import { readScalars, readTab } from "./dist/smoke.js";

const rpc = process.env.TYPEGLASS_RPC_URL;
const fetchOnyx = globalThis.fetch;
const status = await fetchOnyx(new URL("/status", rpc), { signal: AbortSignal.timeout(20_000) });
assert.equal(status.status, 200);
assert.equal((await status.json()).result.node_info.network, "onyx-1");
const { precision, balance } = await readScalars(rpc);
assert.equal(precision, 9007199254740993n);
assert.equal(balance, "0");
console.log("PrecisionSample =", precision);
console.log("Render =", JSON.stringify(balance));
const commits = [];
globalThis.fetch = async (url, init) => {
  const response = await fetchOnyx(url, init);
  if (JSON.parse(init.body).method === "abci_info") {
    const { LastBlockHeight, LastBlockAppHash } = (await response.clone().json()).result.response;
    commits.push([LastBlockHeight, LastBlockAppHash]);
  }
  return response;
};
let tab;
for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    tab = await readTab(rpc);
    break;
  } catch (error) {
    if (error?.kind !== "unstable-height" || attempt === 3) throw error;
    console.log("The app commit advanced during the read. Retrying.");
  }
}
const owner = "g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0";
const bob = "g1s2m34xvdk5nngls3kxncr9vt52qdylwqcncqpw";
assert.deepEqual(tab, {
  ID: 1n, Name: "Gnome Tavern Demo", Owner: owner, Closed: true,
  Members: [{ Addr: owner, Name: "" }, { Addr: bob, Name: "Bob" }],
  Expenses: [{
    ID: 1n, Payer: owner, Amount: 3000000n, Share: 1500000n, Remainder: 0n,
    Desc: "Dinner at the Gnome Tavern", Participants: [owner, bob],
  }],
  Settled: [{ From: bob, To: owner, Amount: 1500000n }],
  NextExpID: 2n,
});
assert.ok(commits.length >= 2);
assert.deepEqual(commits.at(-2), commits.at(-1));
console.log("chain=onyx-1 height=" + commits.at(-1)[0]);
console.log("observedUtc=" + new Date().toISOString());
console.dir(tab, { depth: null });
'@ | node --input-type=module -
  if ($LASTEXITCODE) { throw 'Live consumer read failed' }
} finally {
  Pop-Location
}
```

On December 7, 2026, all three generated bindings compiled in strict mode.
The live consumer returned these results on `onyx-1`.

- `PrecisionSample()` returned exactly `9007199254740993n`.
- wugnot `Render` returned the string `"0"` for the balance path above.
- `GetTab(1n)` returned **Gnome Tavern Demo** at committed height `1680437`.
  The full record matched, including both members, an expense with amount
  `3000000n` and remainder `0n`, and a settlement of `1500000n`.

The first run exhausted the Tavern Tab retry limit as Onyx advanced. The
compiled consumer passed on a rerun from the same fresh project.

### Historical reads

The tested Onyx VM endpoints can return current data for a historical height.
Structured reads operate at the application tip and accept a result only when
the committed height and app hash match before and after traversal. The core
retries only commit mismatches, with at most 12 attempts in a total of 45
seconds. Every attempt starts a new evaluation and fetches its own object data
with up to four independent lookups in flight. Exhausted recovery surfaces
`unstable-height`. Other read errors surface immediately. [Onyx height verification](docs/verification/onyx-second-realm.md#generated-client-at-a-stable-onyx-commit)

## Read from React

The `@typeglass/react` package exposes `useRealmRead` for generated async
functions. Keep the generated client stable across renders. The hook takes
the function followed by its arguments and infers the result from that
function.

```tsx
import { OnyxClient } from "@typeglass/core";
import { useRealmRead } from "@typeglass/react";
import { createClient } from "./tavern-tab.js";

const client = createClient(new OnyxClient("https://rpc.onyx.testnets.gno.land:443"));

export function TavernTab() {
  const read = useRealmRead(client.GetTab, 1n);
  return (
    <section>
      <button onClick={read.refetch}>Refetch</button>
      {read.status === "loading" && <p role="status">Loading tab</p>}
      {read.status === "error" && <p role="alert">{String(read.error)}</p>}
      {read.status === "success" && (
        <>
          <h1>{read.data.Name}</h1>
          <ul>
            {read.data.Members.map(({ Addr, Name }) => (
              <li key={Addr}>{Name || "(unnamed)"} {Addr}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
```

Changing the function or its arguments starts a new read and discards stale
completions. A manual refetch runs the same function with the current
arguments. The error state preserves the original error, including
`OnyxError.kind === "unstable-height"` when a structured read crosses a commit.

### Tavern Tab in Edge

Run this verification from the repository root after frozen install, with
Microsoft Edge installed. Pass the directory of a local `playwright-core`
installation to the script. The path below uses the existing Windows
verification installation.

```powershell
pnpm.cmd build
if ($LASTEXITCODE) { throw 'Workspace build failed' }
$playwright = Join-Path $env:LOCALAPPDATA 'Typeglass\adena-g0-7\node_modules\playwright-core'
node packages/react/test/browser-smoke.mjs $playwright
if ($LASTEXITCODE) { throw 'Browser verification failed' }
```

The script generates the Tavern Tab client, compiles the app in strict mode,
and checks that TypeScript reports `TS2345` for
`useRealmRead(client.GetTab, 1)`. It counts evaluation requests from the
browser and waits for the hook to settle without clicking **Refetch**. Pass
`--force-first-change` after `$playwright` to alter the first closing
app-hash reply and verify automatic recovery with live data.

On December 7, 2026, Edge `158.0.4370.61` connected directly to Onyx from
`http://127.0.0.1:51904`. The generated `GetTab(1n)` and React hook rendered
the verified tab and both member records on the first evaluation attempt,
with zero manual refetches. With `--force-first-change`, the tab rendered
after three evaluation attempts, also with zero manual refetches.

In the earlier manual-refetch replay on December 7, 2026, Edge
`158.0.4370.61` connected directly from `http://127.0.0.1:62773` to Onyx.
The fifth manual refetch succeeded after several commit changes. The rendered
tab ID retained the type `bigint`, and the browser displayed these records.

```text
Gnome Tavern Demo
(unnamed) g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0
Bob g1s2m34xvdk5nngls3kxncr9vt52qdylwqcncqpw
```
