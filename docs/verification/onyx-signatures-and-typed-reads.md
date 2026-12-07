# Onyx signatures and typed reads

| Gate | Outcome |
| --- | --- |
| G0-4 | **PASS.** `vm/qfuncs` exposed public function names, parameter names and types where applicable, and result types across all three required realms. |
| G0-5 | **PASS.** Standalone string, integer, struct, and nonempty slice results all decoded from `vm/qeval_json`. |

The new read-only checks ran on `onyx-1` through `https://rpc.onyx.testnets.gno.land:443`. The replay started at block `1672871` and completed at `2026-12-06T19:34:26.4919155Z`. I assessed the blueprint against the signature fields specified in the task. The repository had no separate blueprint document.

## G0-4 signature discovery

| Realm | Function names observed | Parameter names and types | Result types |
| --- | --- | --- | --- |
| `gno.land/r/gnoland/wugnot` | `TotalSupply`, `BalanceOf`, `Render` | `TotalSupply` has no parameters. `BalanceOf` reports `owner: string`. `Render` reports `path: string`. | `int64`, `int64`, `string`, respectively |
| `gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab` | `GetTab`, `GetMembers` | Both report `tabID: int64`. | `GetTab` reports an expanded struct. `GetMembers` reports a slice of the fully qualified `Member` type. |
| `gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification` | `PrecisionSample` | `Params: null` represents zero parameters. | `int64` |

The wugnot evidence records that `BalanceOf` is declared with `owner address`; its RPC parameter type is `string`. The Tavern Tab evidence shows that `qfuncs` preserves the fields of `GetTab`'s result shape and `qdoc` preserves its declared name, `Tab`. [Wugnot evidence](onyx-first-read.md) · [Tavern Tab signature and struct evidence](onyx-second-realm.md) · [Named-type discovery](onyx-type-discovery.md)

Fresh Typeglass `vm/qfuncs` payload and fresh entries for the two new reads:

```json
[{"FuncName":"PrecisionSample","Params":null,"Results":[{"Name":".res.0","Type":"int64","Value":""}]}]
{"FuncName":"Render","Params":[{"Name":"path","Type":"string","Value":""}],"Results":[{"Name":".res.0","Type":"string","Value":""}]}
{"FuncName":"GetMembers","Params":[{"Name":"tabID","Type":"int64","Value":""}],"Results":[{"Name":".res.0","Type":"[]gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Member","Value":""}]}
```

## G0-5 typed reads

| Case | Declared function and expression | Decoded value | Follow-up queries |
| --- | --- | --- | --- |
| String | wugnot `Render(path string) string`, evaluated for the funded Typeglass address's wrapped-token balance | `"0"` | None. The result is an inline `StringValue`. |
| Integer | Typeglass `PrecisionSample() int64` | `9007199254740993n` exactly | None. The signed little-endian `int64` decodes from `N`. |
| Struct | Tavern Tab `GetTab(tabID int64) Tab`, evaluated as `GetTab(1)` | Tab 1, “Gnome Tavern Demo,” closed, with two members, one expense of `3000000`, and one settlement of `1500000` | `vm/qtype_json` for the schema and `vm/qobject_json` for the tab and referenced objects. |
| Slice | Tavern Tab `GetMembers(tabID int64) []Member`, evaluated as `GetMembers(1)` | Two hydrated members. One name is empty and the other is `"Bob"`. | `vm/qtype_json` for `Member` and three `vm/qobject_json` calls for the backing array and its two element objects. |

The earlier typed-read samples covered an integer and a struct with nested strings and slices. The standalone string and slice reads were added in this replay. [G0-3 precision result](first-realm-onyx.md) · [Full decoded Tab and object traversal](onyx-second-realm.md)

### String and integer wire excerpts

`vm/qdoc` confirmed `func Render(path string) string`. The exact expression was `gno.land/r/gnoland/wugnot.Render("balance/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6")`. After decoding the outer RPC data, `V.value` held the string `"0"`. The Typeglass integer payload below is the previously verified G0-3 response.

```json
{"results":[{"T":{"@type":"/gno.PrimitiveType","value":"16"},"V":{"@type":"/gno.StringValue","value":"0"}}]}
{"results":[{"T":{"@type":"/gno.PrimitiveType","value":"1024"},"N":"AQAAAAAAIAA="}]}
```

### Struct and slice wire excerpts

The recorded `GetTab(1)` payload points to the named struct and its stored object:

```json
{"results":[{"T":{"@type":"/gno.RefType","ID":"gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Tab"},"V":{"@type":"/gno.RefValue","ObjectID":"0808c15d046417b43a2aedd9a12a4b5f592223d0:43","Hash":"e139873ce89656fc9bae81ff9c6528989cf6c04b"}}]}
```

`vm/qdoc` confirmed `func GetMembers(tabID int64) []Member`. The standalone slice payload included the named element type reference, the backing array reference, offset `0`, length `2`, and capacity `2`.

```json
{"results":[{"T":{"@type":"/gno.SliceType","Elt":{"@type":"/gno.RefType","ID":"gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab.Member"},"Vrd":false},"V":{"@type":"/gno.SliceValue","Base":{"@type":"/gno.RefValue","ObjectID":"0808c15d046417b43a2aedd9a12a4b5f592223d0:46","Hash":"9e875a2e06b6b4b6750371f02685bf58ceea4448"},"Offset":"0","Length":"2","Maxcap":"2"}}]}
```

The `Member` schema resolves `Addr` to a declared address backed by string and `Name` to string. The backing array's list held references to two `Member` structs. The replay checked returned object IDs and hashes against those references and used the schema's field order to decode the two objects:

```json
[{"Addr":"g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0","Name":""},{"Addr":"g1s2m34xvdk5nngls3kxncr9vt52qdylwqcncqpw","Name":"Bob"}]
```

## Reproduce the new checks in PowerShell

The read-only commands below were run on Windows. The helper checks HTTP, JSON-RPC and ABCI success before decoding the response payload.

```powershell
$ErrorActionPreference = 'Stop'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'
$status = (Invoke-RestMethod -Uri "$rpc/status" -TimeoutSec 20).result
if ($status.node_info.network -cne 'onyx-1') { throw 'Unexpected chain ID' }
"chain=$($status.node_info.network) height=$($status.sync_info.latest_block_height)"

function Invoke-OnyxQuery ([string]$path, [string]$data) {
  $body = @{
    jsonrpc = '2.0'
    id = 'typeglass-precision'
    method = 'abci_query'
    params = @{
      path = $path
      data = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($data))
    }
  } | ConvertTo-Json -Compress -Depth 5
  $http = Invoke-WebRequest -Uri "$rpc/" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 20
  $reply = $http.Content | ConvertFrom-Json
  $abci = $reply.result.response.ResponseBase
  if ($http.StatusCode -ne 200 -or $reply.error -or -not $abci -or
      $null -ne $abci.Error -or [string]::IsNullOrEmpty($abci.Data)) {
    throw "Query $path failed: HTTP $($http.StatusCode) $($http.Content)"
  }
  [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($abci.Data))
}


$wugnot = 'gno.land/r/gnoland/wugnot'
$tavern = 'gno.land/r/g1sctzhncxenhypj6lhcfa7t9a9np94lj4ctl9w0/taverntab'
$typeglass = 'gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification'

Invoke-OnyxQuery 'vm/qfuncs' $typeglass
foreach ($case in @(
  @{ realm = $wugnot; name = 'Render' }
  @{ realm = $tavern; name = 'GetMembers' }
)) {
  (Invoke-OnyxQuery 'vm/qfuncs' $case.realm | ConvertFrom-Json) |
    Where-Object FuncName -CEQ $case.name | ConvertTo-Json -Depth 8 -Compress
  (Invoke-OnyxQuery 'vm/qdoc' $case.realm | ConvertFrom-Json).funcs |
    Where-Object { $_.name -ceq $case.name -and $_.type -ceq '' } | ConvertTo-Json -Depth 8 -Compress
}
$address = $typeglass.Split('/')[2]
$stringExpression = ('{0}.Render("balance/{1}")' -f $wugnot, $address)
$stringExpression
$stringJson = Invoke-OnyxQuery 'vm/qeval_json' $stringExpression
$stringJson
$stringResult = @(($stringJson | ConvertFrom-Json).results)
if ($stringResult.Count -ne 1 -or
    $stringResult[0].T.'@type' -cne '/gno.PrimitiveType' -or
    $stringResult[0].T.value -cne '16' -or
    $stringResult[0].V.'@type' -cne '/gno.StringValue' -or
    $stringResult[0].V.value -isnot [string]) {
  throw 'Expected one string result'
}
[ordered]@{ decodedString = $stringResult[0].V.value } | ConvertTo-Json -Compress

$sliceJson = Invoke-OnyxQuery 'vm/qeval_json' "$tavern.GetMembers(1)"
$sliceJson
$sliceResult = @(($sliceJson | ConvertFrom-Json).results)
if ($sliceResult.Count -ne 1 -or $sliceResult[0].T.'@type' -cne '/gno.SliceType' -or
    $sliceResult[0].T.Elt.'@type' -cne '/gno.RefType' -or
    $sliceResult[0].V.'@type' -cne '/gno.SliceValue') {
  throw 'Expected one slice result with a named element reference'
}
$elementId = $sliceResult[0].T.Elt.ID
$schemaJson = Invoke-OnyxQuery 'vm/qtype_json' $elementId
$schemaJson
$schema = $schemaJson | ConvertFrom-Json
$fields = @($schema.type.Base.Fields)
if ($schema.typeid -cne $elementId -or $schema.type.Base.'@type' -cne '/gno.StructType' -or
    ($fields.Name -join ',') -cne 'Addr,Name') {
  throw 'Unexpected Member schema'
}

function Get-OnyxObject ($reference, [string]$kind) {
  if ($reference.'@type' -cne '/gno.RefValue') { throw 'Expected an object reference' }
  $object = (Invoke-OnyxQuery 'vm/qobject_json' $reference.ObjectID | ConvertFrom-Json).value
  if ($object.'@type' -cne $kind -or $object.ObjectInfo.ID -cne $reference.ObjectID -or
      $object.ObjectInfo.Hash -cne $reference.Hash) {
    throw "Unexpected object response for $($reference.ObjectID)"
  }
  $object
}

$slice = $sliceResult[0].V
$offset = [int]$slice.Offset
$length = [int]$slice.Length
$array = Get-OnyxObject $slice.Base '/gno.ArrayValue'
ConvertTo-Json -InputObject $array.List -Depth 8 -Compress
if ($offset -lt 0 -or $length -le 0 -or ([long]$offset + $length) -gt $array.List.Count) {
  throw 'Expected a nonempty slice within its backing array'
}

$members = @(
  for ($i = $offset; $i -lt $offset + $length; $i++) {
    $element = $array.List[$i]
    if ($element.T.'@type' -cne '/gno.RefType' -or $element.T.ID -cne $elementId) {
      throw 'Unexpected slice element type'
    }
    $member = Get-OnyxObject $element.V '/gno.StructValue'
    if ($member.Fields.Count -ne $fields.Count) { throw 'Member field count mismatch' }
    $decoded = [ordered]@{}
    for ($j = 0; $j -lt $fields.Count; $j++) {
      $value = $member.Fields[$j].V
      if ($value.'@type' -cne '/gno.StringValue' -or $value.value -isnot [string]) {
        throw 'Expected a string-backed Member field'
      }
      $decoded[$fields[$j].Name] = $value.value
    }
    [pscustomobject]$decoded
  }
)
ConvertTo-Json -InputObject $members -Depth 5 -Compress
"observedUtc=$([DateTime]::UtcNow.ToString('o'))"
```

## Built core smoke

On December 7, 2026, the Windows workspace passed frozen install, lint, strict
typecheck, Vitest (21 tests), and build with Node `24.16.0` and pnpm `12.5.1`.
The smoke imported the emitted JavaScript and used read-only Onyx queries.

From the repository root in PowerShell with the pinned tools on PATH, build and
verify the workspace.

```powershell
pnpm.cmd install --frozen-lockfile
if ($LASTEXITCODE) { throw 'Frozen install failed' }
foreach ($task in 'lint','typecheck','test','build') {
  pnpm.cmd $task
  if ($LASTEXITCODE) { throw "$task failed" }
}
```

Run the live smoke.

```powershell
$ErrorActionPreference = 'Stop'
$env:TYPEGLASS_RPC_URL = 'https://rpc.onyx.testnets.gno.land:443'
@'
import assert from "node:assert/strict";
import { OnyxClient } from "./packages/core/dist/index.js";

const rpc = process.env.TYPEGLASS_RPC_URL;
const status = await fetch(new URL("/status", rpc), {
  signal: AbortSignal.timeout(20_000),
});
assert.equal(status.status, 200);
const { result } = await status.json();
assert.equal(result.node_info.network, "onyx-1");
console.log(`chain=${result.node_info.network} height=${result.sync_info.latest_block_height}`);

const client = new OnyxClient(rpc);
const realm = "gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification";
const precision = (await client.qfuncs(realm)).find(({ name }) => name === "PrecisionSample");
assert.deepEqual(precision, {
  name: "PrecisionSample",
  params: [],
  results: [{ name: ".res.0", type: "int64" }],
});
console.log("qfuncs=" + JSON.stringify(precision));

const integers = await client.qeval(realm + ".PrecisionSample()");
assert.deepEqual(integers, [9007199254740993n]);
console.log("PrecisionSample =", integers[0], "(" + typeof integers[0] + ")");

const address = realm.split("/")[2];
const strings = await client.qeval('gno.land/r/gnoland/wugnot.Render("balance/' + address + '")');
assert.deepEqual(strings, ["0"]);
console.log("wugnot Render =", JSON.stringify(strings[0]), "(" + typeof strings[0] + ")");
console.log("observedUtc=" + new Date().toISOString());
'@ | node --input-type=module -
if ($LASTEXITCODE) { throw "Typeglass live smoke failed with exit $LASTEXITCODE" }
```

The assertions passed with this output.

```text
chain=onyx-1 height=1677159
qfuncs={"name":"PrecisionSample","params":[],"results":[{"name":".res.0","type":"int64"}]}
PrecisionSample = 9007199254740993n (bigint)
wugnot Render = "0" (string)
observedUtc=2026-12-07T00:01:42.503Z
```
