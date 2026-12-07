# Onyx type discovery before evaluation

**PASS with on-chain package metadata.** Starting from the Tavern Tab realm path and function name `GetTab`, Typeglass can discover the declared return type and fetch its schema from Onyx. The procedure used only status, signature, documentation, type, and source queries. It required no function arguments, sample object, wallet, or author repository.

## Network and observations

The official RPC `https://rpc.onyx.testnets.gno.land:443` reported the expected chain ID `onyx-1` at height `1650808`. The tested replay used PowerShell 7.6.10 (`pwsh`) on Windows. [Official Gno network documentation](https://docs.gno.land/resources/gnoland-networks/)

```json
{"observedUtc":"2026-12-05T20:49:54.1555825Z","http":200,"chainId":"onyx-1","height":"1650808","blockTimeUtc":"2026-12-05T20:49:49.171935609Z"}
```

The two package-specific inputs were `gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab` and `GetTab`. All ABCI requests used JSON-RPC `abci_query` with a UTF-8, base64-encoded `data` argument. The helper checked HTTP success, the top-level JSON-RPC error, and `result.response.ResponseBase.Error` before decoding the returned data. [Official JSON-RPC documentation](https://docs.gno.land/resources/rpc-endpoints/)

## Discovery

**1. Read the public signature with `vm/qfuncs`.** The entry at `2026-12-05T20:49:54.8323857Z` supplies the function name, one parameter named `tabID` of type `int64`, and one result slot named `.res.0`. Its result `Type` supplies the structural form with ordered field names and field types, including package-qualified slice element names. This entry has no declared name or type ID for the root result.

```json
{"FuncName":"GetTab","Params":[{"Name":"tabID","Type":"int64","Value":""}],"Results":[{"Name":".res.0","Type":"struct{ID int64; Name string; Owner .uverse.address; Closed bool; Members []gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Member; Expenses []gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Expense; Settled []gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Settlement; NextExpID int64}","Value":""}]}
```

**2. Find the declared result and its owner with `vm/qdoc`.** Request package documentation for the same realm path and select the function entry by name. At `2026-12-05T20:49:55.8111727Z` the function entry preserved the result spelling in both `signature` and `results[0].type`. The top-level `package_path` matched the input realm path. A matching entry in the same metadata's `types` list confirmed that `Tab` is a locally declared struct with `alias: false`. [Official signature and package documentation queries](https://docs.gno.land/users/interact-with-gnokey/)

```json
{"type":"","name":"GetTab","crossing":false,"signature":"func GetTab(tabID int64) Tab","doc":"","params":[{"name":"tabID","type":"int64","doc":""}],"results":[{"name":"","type":"Tab","doc":""}],"file":"taverntab.gno","line":"581"}
```

**3. Derive and verify the root type ID with `vm/qtype_json`.** The official example `gno.land/p/demo/avl.Node` uses the full owning package path, a dot, and the declared type name. The owner here came from `qdoc.package_path`, and the type name came from `qdoc.funcs[].results[0].type` and the matching local `qdoc.types` entry. The candidate was `gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Tab`. At `2026-12-05T20:49:56.6058897Z`, Onyx returned the same ID, a `/gno.DeclaredType` named `Tab` with that package path, and a `/gno.StructType` base with eight named fields. This is the PowerShell projection of the root reply. [Official TypeID query example](https://docs.gno.land/builders/query-state-api/#vmqtype_json)

```json
{"typeid":"gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Tab","typeTag":"/gno.DeclaredType","PkgPath":"gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab","Name":"Tab","baseTag":"/gno.StructType","fieldNames":["ID","Name","Owner","Closed","Members","Expenses","Settled","NextExpID"]}
```

**4. Follow one nested named type.** The first slice of a declared element in the root schema was `Members`. Its `Type.Elt.PkgPath` and `Type.Elt.Name` yielded `gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Member`. A separate `vm/qtype_json` request at `2026-12-05T20:49:57.7904210Z` returned the following decoded wire payload. It identifies the `Addr` and `Name` fields, with `Addr` declared as `address` and both backed by Gno's string primitive (`16`).

```json
{"typeid":"gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Member","type":{"@type":"/gno.DeclaredType","PkgPath":"gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab","Name":"Member","Base":{"@type":"/gno.StructType","Fields":[{"Name":"Addr","Type":{"@type":"/gno.DeclaredType","PkgPath":".uverse","Name":"address","Base":{"@type":"/gno.PrimitiveType","value":"16"}}},{"Name":"Name","Type":{"@type":"/gno.PrimitiveType","value":"16"}}]}}}
```

**5. Cross-check the source.** At `2026-12-05T20:49:58.6918847Z` the live `vm/qfile` response for the filename obtained from `qdoc` contained `func GetTab(tabID int64) Tab {` and `type Tab struct {`. After the live sequence completed, an independent lookup of the author's public source agreed on the function declaration and the two named structs. The repository was unnecessary for discovery. [Author's source](https://github.com/koomboecha/gnome-tavern-tab/blob/main/realm/taverntab.gno)

## Reproduce in PowerShell on Windows

Run this block in PowerShell 7. It was tested as written with only the realm path and function name as package-specific inputs. The script intentionally checks for the one-result, locally declared struct pattern exercised here.

```powershell
$ErrorActionPreference = 'Stop'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'
$realm = 'gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab'
$functionName = 'GetTab'

$statusHttp = Invoke-WebRequest -Uri "$rpc/status" -TimeoutSec 20
$status = $statusHttp.Content | ConvertFrom-Json
if ($statusHttp.StatusCode -ne 200 -or $status.error -or $status.result.node_info.network -cne 'onyx-1') {
  throw $statusHttp.Content
}
[ordered]@{
  observedUtc = [DateTime]::UtcNow.ToString('o')
  http = [int]$statusHttp.StatusCode
  chainId = $status.result.node_info.network
  height = $status.result.sync_info.latest_block_height
  blockTimeUtc = $status.result.sync_info.latest_block_time
} | ConvertTo-Json -Compress

function Invoke-GnoDiscovery ([string]$path, [string]$data) {
  $request = @{
    jsonrpc = '2.0'
    id = 'typeglass-discovery'
    method = 'abci_query'
    params = @{
      path = $path
      data = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($data))
    }
  } | ConvertTo-Json -Depth 5 -Compress
  $http = Invoke-WebRequest -Uri "$rpc/" -Method Post -ContentType 'application/json' -Body $request -TimeoutSec 20 -SkipHttpErrorCheck
  if ($http.StatusCode -ne 200) { throw "HTTP $($http.StatusCode) $($http.Content)" }
  $body = $http.Content | ConvertFrom-Json
  $abci = $body.result.response.ResponseBase
  if ($body.error -or -not $abci -or $null -ne $abci.Error -or [string]::IsNullOrEmpty($abci.Data)) {
    throw "HTTP $($http.StatusCode) $($http.Content)"
  }
  [pscustomobject]@{
    observedUtc = [DateTime]::UtcNow.ToString('o')
    text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($abci.Data))
  }
}

$signatures = Invoke-GnoDiscovery 'vm/qfuncs' $realm
$signatures.observedUtc
$signature = @($signatures.text | ConvertFrom-Json | Where-Object FuncName -CEQ $functionName)
if ($signature.Count -ne 1) { throw "Expected exactly one signature for $functionName" }
$signature[0] | ConvertTo-Json -Depth 8 -Compress

$doc = Invoke-GnoDiscovery 'vm/qdoc' $realm
$doc.observedUtc
$pkg = $doc.text | ConvertFrom-Json
$decl = @($pkg.funcs | Where-Object name -CEQ $functionName)
if ($pkg.package_path -cne $realm -or
    $decl.Count -ne 1 -or @($decl[0].results).Count -ne 1) {
  throw 'Expected one declaration with one result in the requested package'
}
$decl = $decl[0]
$decl | ConvertTo-Json -Depth 8 -Compress
$resultName = $decl.results[0].type
$localType = @($pkg.types | Where-Object name -CEQ $resultName)
if ($resultName -cnotmatch '^[A-Za-z_][A-Za-z_0-9]*$' -or
    $localType.Count -ne 1 -or $localType[0].alias -ne $false -or
    $localType[0].kind -cne 'struct') {
  throw 'Expected a locally declared named struct result'
}

$rootId = "$($pkg.package_path).$($localType[0].name)"
$rootReply = Invoke-GnoDiscovery 'vm/qtype_json' $rootId
$rootReply.observedUtc
$root = $rootReply.text | ConvertFrom-Json
if ($root.typeid -cne $rootId -or $root.type.'@type' -cne '/gno.DeclaredType' -or
    $root.type.PkgPath -cne $pkg.package_path -or $root.type.Name -cne $resultName -or
    $root.type.Base.'@type' -cne '/gno.StructType') {
  throw 'Unexpected root type'
}
[ordered]@{
  typeid = $root.typeid
  typeTag = $root.type.'@type'
  PkgPath = $root.type.PkgPath
  Name = $root.type.Name
  baseTag = $root.type.Base.'@type'
  fieldNames = @($root.type.Base.Fields.Name)
} | ConvertTo-Json -Depth 6 -Compress

$nestedField = $root.type.Base.Fields | Where-Object {
  $_.Type.'@type' -ceq '/gno.SliceType' -and $_.Type.Elt.'@type' -ceq '/gno.DeclaredType'
} | Select-Object -First 1
if (-not $nestedField) { throw 'Expected a slice with a declared element type' }
$nestedField | ConvertTo-Json -Depth 20 -Compress
$nestedId = "$($nestedField.Type.Elt.PkgPath).$($nestedField.Type.Elt.Name)"
$nestedReply = Invoke-GnoDiscovery 'vm/qtype_json' $nestedId
$nestedReply.observedUtc
$nested = $nestedReply.text | ConvertFrom-Json
if ($nested.typeid -cne $nestedId -or
    $nested.type.'@type' -cne '/gno.DeclaredType' -or
    $nested.type.PkgPath -cne $nestedField.Type.Elt.PkgPath -or
    $nested.type.Name -cne $nestedField.Type.Elt.Name) {
  throw 'Unexpected nested type'
}
$nestedReply.text

# Cross-check the declaration against deployed source using the filename from qdoc.
$source = Invoke-GnoDiscovery 'vm/qfile' "$realm/$($decl.file)"
$source.observedUtc
$declarationPattern = '^' + [regex]::Escape($decl.signature) + '\s*\{'
$localTypePattern = '^type\s+' + [regex]::Escape($resultName) + '\s+struct\b'
$deployedLines = $source.text -split '\r?\n'
$functionLine = $deployedLines | Select-String -CaseSensitive -Pattern $declarationPattern
if (-not $functionLine) { throw 'Function declaration missing from deployed source' }
$functionLine
$deployedLines | Select-String -CaseSensitive -Pattern $localTypePattern
$PSVersionTable.PSVersion.ToString()
```

## Implication for Typeglass

Use `qfuncs` to discover the callable signature, `qdoc` to recover the declared result's identity, and `qtype_json` to obtain the schema before generating the client. This is enough to emit a named TypeScript `Tab` return type for `GetTab` without invoking the realm function. The flattened `qfuncs` result can provide the outer shape for an anonymous structural return, with separate resolution still needed for the nested named definitions. An imported result would require resolving its source package qualifier to the actual import path before assembling the type ID. Imported results, aliases, pointers, multiple results, and coverage across other deployments remain untested by this replay.

## Built core smoke

On December 7, 2026, the Windows workspace passed lint, strict typecheck,
Vitest (35 tests), and build with Node `24.16.0` and pnpm `12.5.1`.
The live smoke used the built `OnyxClient.discoverNamedResult` API. Its inputs
were the RPC URL, realm path, and function name. The request log contains one
signature query, one documentation query, and one lookup per named type.

`discoverNamedResult` accepts a public function with a single locally declared
struct result. It returns the callable signature, `rootTypeId`, and a flat
`types` array with ordered struct fields. Named references carry a type ID,
so an emitter can look up the declaration even when references form a cycle.
Each discovery allows up to 32 named lookups, 32 levels of inline type nesting
below a base descriptor, and 4,096 decoded type descriptors.

From the repository root in PowerShell with the pinned tools on PATH, verify
the workspace and build the core.

```powershell
foreach ($task in 'lint','typecheck','test','build') {
  pnpm.cmd $task
  if ($LASTEXITCODE) { throw "$task failed" }
}
```

Run the live metadata-only smoke.

```powershell
$ErrorActionPreference = 'Stop'
$env:TYPEGLASS_RPC_URL = 'https://rpc.onyx.testnets.gno.land:443'
$env:TYPEGLASS_REALM = 'gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab'
$env:TYPEGLASS_FUNCTION = 'GetTab'

@'
import assert from "node:assert/strict";
import { OnyxClient } from "./packages/core/dist/index.js";

const rpc = process.env.TYPEGLASS_RPC_URL;
const realm = process.env.TYPEGLASS_REALM;
const fn = process.env.TYPEGLASS_FUNCTION;
const status = await fetch(new URL("/status", rpc), {
  signal: AbortSignal.timeout(20_000),
});
assert.equal(status.status, 200);
const { result } = await status.json();
assert.equal(result.node_info.network, "onyx-1");
console.log("chain=" + result.node_info.network + " height=" + result.sync_info.latest_block_height);

const allowed = new Set(["vm/qfuncs", "vm/qdoc", "vm/qtype_json"]);
const queries = [];
const fetchOnyx = globalThis.fetch;
globalThis.fetch = (url, init) => {
  const { method, params } = JSON.parse(init.body);
  assert.equal(method, "abci_query");
  assert.ok(allowed.has(params.path), params.path);
  queries.push(params.path + " " + Buffer.from(params.data, "base64").toString("utf8"));
  return fetchOnyx(url, init);
};

const schema = await new OnyxClient(rpc).discoverNamedResult(realm, fn);
assert.equal(schema.signature.name, fn);
assert.deepEqual(schema.signature.params, [{ name: "tabID", type: "int64" }]);
assert.equal(schema.signature.results.length, 1);
assert.equal(schema.rootTypeId, realm + ".Tab");
const tab = schema.types.find(({ typeId }) => typeId === schema.rootTypeId);
assert.equal(tab.base.kind, "struct");
assert.deepEqual(tab.base.fields.map(({ name }) => name), [
  "ID", "Name", "Owner", "Closed", "Members", "Expenses", "Settled", "NextExpID",
]);
const members = tab.base.fields.find(({ name }) => name === "Members");
assert.deepEqual(members.type, {
  kind: "slice",
  element: { kind: "named", typeId: realm + ".Member" },
});
const member = schema.types.find(({ typeId }) => typeId === members.type.element.typeId);
assert.equal(member.base.kind, "struct");
assert.deepEqual(member.base.fields.map(({ name }) => name), ["Addr", "Name"]);
assert.deepEqual(queries, [
  "vm/qfuncs " + realm,
  "vm/qdoc " + realm,
  ...["Tab", "Member", "Expense", "Settlement"].map((name) => "vm/qtype_json " + realm + "." + name),
]);

const primitives = { "4": "bool", "16": "string", "1024": "int64" };
function display(type) {
  switch (type.kind) {
    case "primitive": return primitives[type.code] ?? type.code;
    case "builtin": return type.name + " (" + display(type.base) + ")";
    case "named": return schema.types.find(({ typeId }) => typeId === type.typeId).name;
    case "slice": return "[]" + display(type.element);
    default: throw new Error("Unexpected smoke type " + type.kind);
  }
}
console.log(schema.signature.name + "(tabID int64) -> " + tab.name);
for (const { name, base } of [tab, member]) {
  console.log(name + ": " + base.fields.map((field) => field.name + " " + display(field.type)).join(", "));
}
console.log("queryPaths=" + queries.map((query) => query.split(" ")[0]).join(","));
console.log("observedUtc=" + new Date().toISOString());
'@ | node --input-type=module -
if ($LASTEXITCODE) { throw "Named discovery smoke failed with exit $LASTEXITCODE" }
```

The smoke passed and printed these results.

```text
chain=onyx-1 height=1679170
GetTab(tabID int64) -> Tab
Tab: ID int64, Name string, Owner address (string), Closed bool, Members []Member, Expenses []Expense, Settled []Settlement, NextExpID int64
Member: Addr address (string), Name string
queryPaths=vm/qfuncs,vm/qdoc,vm/qtype_json,vm/qtype_json,vm/qtype_json,vm/qtype_json
observedUtc=2026-12-07T02:06:24.634Z
```

## TypeScript declaration generation

The built `emitTypeScriptDeclarations(schema)` API returns declaration source and
diagnostics. The emitter orders the root first and sorts the other reachable
definitions by type ID. It preserves field order and uses stable suffixes when
generated names collide. Unsupported types become `unknown` with diagnostics
that identify their schema location.

On December 7, 2026, the Windows workspace passed lint, strict typecheck, all
39 Vitest tests, and build. Live generation resolved `Tab`, `Member`, `Expense`,
and `Settlement` on `onyx-1` at height `1679373` with zero emitter diagnostics.
The strict consumer accepted `getTab(1n)`, rejected `getTab(1)`, and verified
that `Tab.Members` is `Member[]` with string `Addr` and `Name` fields.

Run the following from the repository root in PowerShell after `pnpm.cmd build`.
It writes the `.d.ts` and the compile-only consumer to a temporary directory.

```powershell
$ErrorActionPreference = 'Stop'
$scratch = Join-Path $env:TEMP ('typeglass-emit-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $scratch | Out-Null
$env:TYPEGLASS_RPC_URL = 'https://rpc.onyx.testnets.gno.land:443'
$env:TYPEGLASS_REALM = 'gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab'
$env:TYPEGLASS_FUNCTION = 'GetTab'
$env:TYPEGLASS_DECLARATION = Join-Path $scratch 'tavern-tab.d.ts'

@'
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { emitTypeScriptDeclarations, OnyxClient } from "./packages/core/dist/index.js";

const rpc = process.env.TYPEGLASS_RPC_URL;
const status = await fetch(new URL("/status", rpc), { signal: AbortSignal.timeout(20_000) });
assert.equal(status.status, 200);
const { result } = await status.json();
assert.equal(result.node_info.network, "onyx-1");
const client = new OnyxClient(rpc);
const schema = await client.discoverNamedResult(process.env.TYPEGLASS_REALM, process.env.TYPEGLASS_FUNCTION);
const { source, diagnostics } = emitTypeScriptDeclarations(schema);
assert.deepEqual(diagnostics, []);
await writeFile(process.env.TYPEGLASS_DECLARATION, source);
console.log("chain=" + result.node_info.network + " height=" + result.sync_info.latest_block_height);
console.log("types=" + schema.types.map(({ name }) => name).join(",") + " diagnostics=" + diagnostics.length);
console.log("observedUtc=" + new Date().toISOString());
console.log(source.trimEnd());
'@ | node --input-type=module -
if ($LASTEXITCODE) { throw 'Live declaration generation failed' }

$check = Join-Path $scratch 'consumer.ts'
@'
import type { GetTab, Member, Tab } from "./tavern-tab.js";

declare const getTab: typeof GetTab;
const tab = getTab(1n);
// @ts-expect-error An ordinary number is rejected.
getTab(1);

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false;
type Check<T extends true> = T;
type Argument = Check<Equal<Parameters<typeof getTab>[0], bigint>>;
type Return = Check<Equal<typeof tab, Tab>>;
type Members = Check<Equal<typeof tab.Members, Member[]>>;
type Addr = Check<Equal<Member["Addr"], string>>;
type Name = Check<Equal<Member["Name"], string>>;
'@ | Set-Content -LiteralPath $check -Encoding utf8

pnpm.cmd exec tsc --strict --noEmit --target ES2024 --module NodeNext $check
if ($LASTEXITCODE) { throw 'Strict consumer compilation failed' }
'strictCompile=PASS'
```

Generated excerpt

```ts
export type Member = {
  Addr: string;
  Name: string;
};

export declare function GetTab(tabID: bigint): Tab;
```

The replay printed `types=Tab,Member,Expense,Settlement diagnostics=0` and
`strictCompile=PASS` at `2026-12-07T02:18:48.497Z`.
