# Onyx second realm read

**PASS.** Onyx returned the public signature for Tavern Tab's `GetTab`, and the typed read resolved to a named struct with nested lists from live realm state.

## Network and realm

Observed on 2026-12-05 UTC with PowerShell 7.6.10 on Windows. At `20:44:08.1162758Z`, `https://rpc.onyx.testnets.gno.land:443/status` returned HTTP 200 and the expected chain ID `onyx-1`, at height `1650715` with block timestamp `2026-12-05T20:44:02.801382835Z`. The node reported `node_info.version: "v1.0.0-rc.0"`. [Official Gno network documentation](https://docs.gno.land/resources/gnoland-networks/)

I chose **Tavern Tab**, a publicly identified Gnome Tavern Hackathon project with a documented deployment and demo tab. Its exact realm path is `gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab`. The project's public materials establish its hackathon affiliation. Formal DoraHacks submission status remains unverified. I confirmed deployment independently by fetching signatures and source from Onyx. [Project and deployment record](https://github.com/koomboecha/gnome-tavern-tab#3-deploy-to-onyx-testnet-live--28-nov-2026) · [Realm on Onyx](https://gnoweb.onyx.testnets.gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab)

## Signature and source

`vm/qfuncs` returned the following entry at `20:44:09.8217819Z`. It supplies the parameter name and type and the structural form of the result. The deployed source declares the named result `Tab`. [Gno signature query documentation](https://docs.gno.land/users/interact-with-gnokey/#vmqfuncs)

```json
{"FuncName":"GetTab","Params":[{"Name":"tabID","Type":"int64","Value":""}],"Results":[{"Name":".res.0","Type":"struct{ID int64; Name string; Owner .uverse.address; Closed bool; Members []gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Member; Expenses []gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Expense; Settled []gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Settlement; NextExpID int64}","Value":""}]}
```

Deployed source from `vm/qfile` on `<realm>/taverntab.gno`:

```go
func GetTab(tabID int64) Tab {
    idx := findTabIndex(tabID)
    if idx == -1 {
        panic("tab not found")
    }
    return tabs[idx]
}
```

The function looks up an existing tab by ID and returns its stored record. ID `1` is the public demo tab documented by the project. [Public realm source](https://github.com/koomboecha/gnome-tavern-tab/blob/main/realm/taverntab.gno) · [Demo walkthrough](https://github.com/koomboecha/gnome-tavern-tab#4-demo-walkthrough-verified-live--see-docsdemorun2026-11-28md)

## Typed read and schema

I sent `gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.GetTab(1)` to `vm/qeval_json`. At `20:44:11.7303043Z` the response was HTTP 200 with no JSON-RPC error. This is the raw `ResponseBase` excerpt:

```json
{
  "Error": null,
  "Data": "eyJyZXN1bHRzIjpbeyJUIjp7IkB0eXBlIjoiL2duby5SZWZUeXBlIiwiSUQiOiJnbm8ubGFuZC9yL2cxc2N0emhuY3hlbmh5cGo2bGhjZmE3dDlhOW5wOTRsajRjdGw5dzAvdGF2ZXJudGFiLlRhYiJ9LCJWIjp7IkB0eXBlIjoiL2duby5SZWZWYWx1ZSIsIk9iamVjdElEIjoiMDgwOGMxNWQwNDY0MTdiNDNhMmFlZGQ5YTEyYTRiNWY1OTIyMjNkMDo0MyIsIkhhc2giOiJlMTM5ODczY2U4OTY1NmZjOWJhZTgxZmY5YzY1Mjg5ODljZjZjMDRiIn19XX0="
}
```

Base64-decoding `Data` to UTF-8 produced this exact typed JSON:

```json
{"results":[{"T":{"@type":"/gno.RefType","ID":"gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Tab"},"V":{"@type":"/gno.RefValue","ObjectID":"0808c15d046417b43a2aedd9a12a4b5f592223d0:43","Hash":"e139873ce89656fc9bae81ff9c6528989cf6c04b"}}]}
```

`vm/qtype_json` on that exact type ID succeeded at `20:44:12.8891152Z`. It returned a `DeclaredType` named `Tab` whose `StructType.Fields` array supplies all eight field names and types in order. It includes nested declarations for `Member`, `Expense`, and `Settlement` in the slice element descriptors and resolves the declared `address` to a string primitive. Two entries from `type.Base.Fields`:

```json
[
  {"Name":"ID","Type":{"@type":"/gno.PrimitiveType","value":"1024"}},
  {"Name":"Owner","Type":{"@type":"/gno.DeclaredType","PkgPath":".uverse","Name":"address","Base":{"@type":"/gno.PrimitiveType","value":"16"}}}
]
```

`vm/qobject_json` on the returned object ID produced a `StructValue` whose `Fields` are positional. The decoder paired them with the schema by index, then followed each slice's `Base.ObjectID` to its backing `ArrayValue.List` and applied `Offset` and `Length`. The sample contains populated `[]Member`, `[]Expense`, `[]Settlement`, and `[]address` fields. The schema supplies those element types. The observed lengths were two, one, one, and two respectively. The signature alone supplies the three top-level slice element type names without their definitions or lengths. [Gno structured query and Amino documentation](https://docs.gno.land/builders/query-state-api/)

For example, the raw `Fields[0]` on the tab object carried `{"T":{"@type":"/gno.PrimitiveType","value":"1024"},"N":"AQAAAAAAAAA="}`. I read eight numeric bytes as signed little-endian `System.Int64` and decoded typed strings from `StringValue.value`. The expense's `Remainder` field carried type `1024` with an omitted `N` and decoded as zero, consistent with the omitted zero value of the upstream eight-byte field and the sample's exact split. The decoder checked the IDs and reported hashes of all nine fetched objects against their references. The requests ran at latest state and the hash comparison is a consistency check across responses. [Upstream TypedValue definition](https://github.com/gnolang/gno/blob/v1.8.0/gnovm/pkg/gnolang/values.go)

Decoded value at `20:44:22.0569810Z`. The JSON display prints the PowerShell integers in decimal. The in-memory values used `System.Int64`.

```json
{
  "ID": 1,
  "Name": "Gnome Tavern Demo",
  "Owner": "g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0",
  "Closed": true,
  "Members": [
    {"Addr":"g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0","Name":""},
    {"Addr":"g1s2m34xvdk5nngls3kxncr9vt52qdylwqcncqpw","Name":"Bob"}
  ],
  "Expenses": [
    {
      "ID": 1,
      "Payer": "g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0",
      "Amount": 3000000,
      "Share": 1500000,
      "Remainder": 0,
      "Desc": "Dinner at the Gnome Tavern",
      "Participants": ["g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0","g1s2m34xvdk5nngls3kxncr9vt52qdylwqcncqpw"]
    }
  ],
  "Settled": [
    {"From":"g1s2m34xvdk5nngls3kxncr9vt52qdylwqcncqpw","To":"g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0","Amount":1500000}
  ],
  "NextExpID": 2
}
```

All queries in this path succeeded at both HTTP and ABCI layers. No fallback was needed.

## Proposed TypeScript declaration

This client shape follows the schema field names and maps Gno `int64` to `bigint` and `address` to `string`. It describes the hydrated value after resolving its references.

```typescript
interface Member {
  Addr: string
  Name: string
}

interface Expense {
  ID: bigint
  Payer: string
  Amount: bigint
  Share: bigint
  Remainder: bigint
  Desc: string
  Participants: string[]
}

interface Settlement {
  From: string
  To: string
  Amount: bigint
}

interface Tab {
  ID: bigint
  Name: string
  Owner: string
  Closed: boolean
  Members: Member[]
  Expenses: Expense[]
  Settled: Settlement[]
  NextExpID: bigint
}

declare function GetTab(tabID: bigint): Promise<Tab>
```

## Reproduce in PowerShell on Windows

The following block was run as written on PowerShell 7.6.10. It checks network identity first and uses the same base64 JSON-RPC request format as the first verification. The decoder covers the shapes exercised by this sample.

```powershell
$ErrorActionPreference = 'Stop'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'
$statusHttp = Invoke-WebRequest -Uri "$rpc/status" -TimeoutSec 20
$status = $statusHttp.Content | ConvertFrom-Json
if ($statusHttp.StatusCode -ne 200 -or $status.error -or $status.result.node_info.network -cne 'onyx-1') {
  throw $statusHttp.Content
}
[pscustomobject]@{
  observedUtc = [DateTime]::UtcNow.ToString('o')
  chainId = $status.result.node_info.network
  version = $status.result.node_info.version
  height = $status.result.sync_info.latest_block_height
  blockTimeUtc = $status.result.sync_info.latest_block_time
} | ConvertTo-Json -Compress

function Invoke-GnoQuery ([string]$path, [string]$data) {
  $request = @{
    jsonrpc = '2.0'
    id = 'typeglass-verify'
    method = 'abci_query'
    params = @{
      path = $path
      data = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($data))
    }
  } | ConvertTo-Json -Depth 5 -Compress
  $http = Invoke-WebRequest -Uri "$rpc/" -Method Post -ContentType 'application/json' -Body $request -TimeoutSec 20 -SkipHttpErrorCheck
  $body = $http.Content | ConvertFrom-Json
  $abci = $body.result.response.ResponseBase
  if ($http.StatusCode -ne 200 -or $body.error -or -not $abci -or $null -ne $abci.Error -or [string]::IsNullOrEmpty($abci.Data)) {
    throw "HTTP $($http.StatusCode) $($http.Content)"
  }
  [pscustomobject]@{
    observedUtc = [DateTime]::UtcNow.ToString('o')
    http = [int]$http.StatusCode
    raw = $http.Content
    text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($abci.Data))
  }
}

$realm = 'gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab'
$signatures = Invoke-GnoQuery 'vm/qfuncs' $realm
$signatures.observedUtc
$signatures.text | ConvertFrom-Json | Where-Object FuncName -CEQ 'GetTab' |
  ConvertTo-Json -Depth 8 -Compress
$source = Invoke-GnoQuery 'vm/qfile' "$realm/taverntab.gno"
$source.text -split '\r?\n' | Select-String -Pattern '^func GetTab\(' -Context 0,6

$read = Invoke-GnoQuery 'vm/qeval_json' "$realm.GetTab(1)"
$read.observedUtc
$read.raw
$read.text
$results = @(($read.text | ConvertFrom-Json).results)
if ($results.Count -ne 1 -or $results[0].T.'@type' -cne '/gno.RefType' -or $results[0].T.ID -cne "$realm.Tab") {
  throw 'Expected one Tab result'
}
$root = $results[0]
$schema = Invoke-GnoQuery 'vm/qtype_json' $root.T.ID
$schema.observedUtc
$schema.text
$type = ($schema.text | ConvertFrom-Json).type

function Resolve-TabObject ($ref, [string]$kind) {
  if ($ref.'@type' -cne '/gno.RefValue') { throw 'Expected a persisted reference' }
  $answer = Invoke-GnoQuery 'vm/qobject_json' $ref.ObjectID
  $object = ($answer.text | ConvertFrom-Json).value
  if ($object.'@type' -cne $kind -or $object.ObjectInfo.ID -cne $ref.ObjectID -or
      $object.ObjectInfo.Hash -cne $ref.Hash) {
    throw "Unexpected object metadata for $($ref.ObjectID)"
  }
  $object
}

function Decode-TabValue ($node, $type) {
  switch -CaseSensitive ($type.'@type') {
    '/gno.DeclaredType' { return ,(Decode-TabValue $node $type.Base) }
    '/gno.StructType' {
      $struct = Resolve-TabObject $node.V '/gno.StructValue'
      if ($struct.Fields.Count -ne $type.Fields.Count) { throw 'Struct field count mismatch' }
      $decoded = [ordered]@{}
      for ($index = 0; $index -lt $type.Fields.Count; $index++) {
        $field = $type.Fields[$index]
        $decoded[$field.Name] = Decode-TabValue $struct.Fields[$index] $field.Type
      }
      return $decoded
    }
    '/gno.SliceType' {
      $slice = $node.V
      if ($slice.'@type' -cne '/gno.SliceValue') { throw 'Expected a slice value' }
      $array = Resolve-TabObject $slice.Base '/gno.ArrayValue'
      $offset = [int]$slice.Offset
      $length = [int]$slice.Length
      if ($offset -lt 0 -or $length -lt 0 -or ([long]$offset + $length) -gt $array.List.Count) {
        throw 'Slice outside backing array'
      }
      $items = [Collections.Generic.List[object]]::new()
      for ($index = $offset; $index -lt ($offset + $length); $index++) {
        $items.Add((Decode-TabValue $array.List[$index] $type.Elt))
      }
      return ,$items.ToArray()
    }
    '/gno.PrimitiveType' {
      if ($type.value -ceq '16' -and $node.V.'@type' -ceq '/gno.StringValue') {
        return $node.V.value
      }
      if ($type.value -cin @('4', '1024') -and $node.T.value -ceq $type.value) {
        $number = [long]0
        if ($null -ne $node.N) {
          $bytes = [Convert]::FromBase64String($node.N)
          if ($bytes.Length -ne 8) { throw 'Expected eight numeric bytes' }
          $number = [System.Buffers.Binary.BinaryPrimitives]::ReadInt64LittleEndian($bytes)
        }
        if ($type.value -ceq '4') {
          if ($number -notin 0, 1) { throw 'Invalid bool' }
          return ($number -eq 1)
        }
        return $number
      }
      throw "Unhandled primitive $($type.value)"
    }
    default { throw "Unhandled type $($type.'@type')" }
  }
}

$tab = Decode-TabValue $root $type
$tab | ConvertTo-Json -Depth 12
$tab.Expenses[0].Amount.GetType().FullName
[DateTime]::UtcNow.ToString('o')
$PSVersionTable.PSVersion.ToString()
```

## What this adds

The first realm established a scalar read. Tavern Tab shows that the discovery signature can expose a structural type while the read supplies the declared type's identity. For this sample, `qtype_json` provides enough schema information to generate the TypeScript declaration and `qobject_json` supplies the values needed to hydrate it at runtime. Still untested are how to obtain a result's declared type ID before evaluating a function whose discovery signature gives only the structural form, decoding nil or empty slices, negative or beyond-safe-integer samples, other complex types, and behavior across realm upgrades.

## Generated client at a stable Onyx commit

`emitTypeScriptClient` generated a TypeScript `createClient(rpc)` factory from
live metadata. The emitted `GetTab(tabID: bigint): Promise<Tab>` used the
shared decoder through `OnyxClient.qevalStructured`. The binding rejected an
ordinary number and a value outside the signed 64-bit range before any RPC.

**Height behavior.** Onyx accepted `params.height` on both `vm/qeval_json` and
`vm/qobject_json`. Both reported `Height: "0"` and returned live Tavern Tab
data when asked for `1467297`, one block before the package height `1467298`
advertised by `vm/qpkgmeta_json`. Both returned an ABCI error at future height
`1689576`. The client sends the committed height in every VM request and
accepts a traversal only when `abci_info` reports the same committed height
and app hash before and after it. An advancing commit causes the traversal to
retry from the start, with at most three attempts. This uses one RPC endpoint
serving a consistent application tip and supports reads at that observed tip.
[ABCI query and info formats](https://docs.gno.land/resources/rpc-endpoints/)

On December 7, 2026, the Windows workspace passed lint, strict typecheck, all
54 Vitest tests, and build. From the repository root with the pinned tools
on PATH, run the workspace checks and build the core.

```powershell
foreach ($task in 'lint','typecheck','test','build') {
  pnpm.cmd $task
  if ($LASTEXITCODE) { throw "$task failed" }
}
```

Run the following to generate the client, compile it in strict mode, and
evaluate it from the emitted JavaScript. The generated files go under the
ignored `packages/core/dist` directory.

```powershell
$ErrorActionPreference = 'Stop'
$env:TYPEGLASS_RPC_URL = 'https://rpc.onyx.testnets.gno.land:443'
$env:TYPEGLASS_REALM = 'gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab'
$env:TYPEGLASS_SMOKE = Join-Path (Resolve-Path packages/core/dist).Path ('tavern-smoke-' + [guid]::NewGuid())
New-Item -Path $env:TYPEGLASS_SMOKE -ItemType Directory | Out-Null

@'
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { OnyxClient, emitTypeScriptClient } from "./packages/core/dist/index.js";

const rpc = process.env.TYPEGLASS_RPC_URL;
const status = await fetch(new URL("/status", rpc), { signal: AbortSignal.timeout(20_000) });
assert.equal(status.status, 200);
assert.equal((await status.json()).result.node_info.network, "onyx-1");
const schema = await new OnyxClient(rpc).discoverNamedResult(process.env.TYPEGLASS_REALM, "GetTab");
const { source, diagnostics } = emitTypeScriptClient(schema);
assert.deepEqual(diagnostics, []);
await writeFile(join(process.env.TYPEGLASS_SMOKE, "tavern-tab.ts"), source);
'@ | node --input-type=module -
if ($LASTEXITCODE) { throw 'Live client generation failed' }

$generated = Join-Path $env:TYPEGLASS_SMOKE 'tavern-tab.ts'
$js = Join-Path $env:TYPEGLASS_SMOKE 'js'
pnpm.cmd exec tsc --strict --target ES2024 --module NodeNext --rootDir $env:TYPEGLASS_SMOKE --outDir $js $generated
if ($LASTEXITCODE) { throw 'Strict client compilation failed' }

@'
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { OnyxClient } from "./packages/core/dist/index.js";

const { createClient } = await import(pathToFileURL(join(process.env.TYPEGLASS_SMOKE, "js", "tavern-tab.js")));
const trace = [];
const fetchOnyx = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const { method, params } = JSON.parse(init.body);
  const response = await fetchOnyx(url, init);
  if (method === "abci_info") {
    const reply = (await response.clone().json()).result.response;
    trace.push({ method, height: reply.LastBlockHeight, hash: reply.LastBlockAppHash });
  } else {
    assert.equal(method, "abci_query");
    trace.push({ method, path: params.path, height: params.height,
      input: Buffer.from(params.data, "base64").toString("utf8") });
  }
  return response;
};

const client = createClient(new OnyxClient(process.env.TYPEGLASS_RPC_URL));
await assert.rejects(client.GetTab(1), TypeError);
await assert.rejects(client.GetTab(2n ** 63n), RangeError);
assert.equal(trace.length, 0);

const tab = await client.GetTab(1n);
const first = "g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0";
const second = "g1s2m34xvdk5nngls3kxncr9vt52qdylwqcncqpw";
assert.deepEqual(tab, {
  ID: 1n, Name: "Gnome Tavern Demo", Owner: first, Closed: true,
  Members: [{ Addr: first, Name: "" }, { Addr: second, Name: "Bob" }],
  Expenses: [{
    ID: 1n, Payer: first, Amount: 3000000n, Share: 1500000n, Remainder: 0n,
    Desc: "Dinner at the Gnome Tavern", Participants: [first, second],
  }],
  Settled: [{ From: second, To: first, Amount: 1500000n }],
  NextExpID: 2n,
});
const after = trace.pop();
const beforeIndex = trace.findLastIndex(({ method }) => method === "abci_info");
assert.deepEqual(trace[beforeIndex], after);
const pinned = trace.slice(beforeIndex + 1);
assert.equal(pinned[0].path, "vm/qeval_json");
assert.equal(pinned[0].input, process.env.TYPEGLASS_REALM + ".GetTab(int64(1))");
assert.equal(pinned.length, 10);
assert.ok(pinned.slice(1).every(({ path }) => path === "vm/qobject_json"));
assert.ok(pinned.every(({ height }) => height === after.height));
console.log("chain=onyx-1 height=" + after.height + " objectQueries=" + (pinned.length - 1));
console.log("observedUtc=" + new Date().toISOString());
console.dir(tab, { depth: null });
'@ | node --input-type=module -
if ($LASTEXITCODE) { throw 'Generated client smoke failed' }
```

The JavaScript run passed at `2026-12-07T02:37:27.854Z`. It observed one
evaluation followed by nine object lookups at committed height `1679675`.
The full-value assertions passed, including the named member, participants,
expense, and settlement.

```text
chain=onyx-1 height=1679675 objectQueries=9
ID=1n Name="Gnome Tavern Demo" Closed=true NextExpID=2n
Members=["", "Bob"]
Expense Amount=3000000n Share=1500000n Remainder=0n
Settlement Amount=1500000n
```
