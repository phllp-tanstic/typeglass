# Catalog Count on Onyx

The empty catalog returned `(0 int64)` from `vm/qeval` and this result from
`vm/qeval_json` on `onyx-1`. The Typeglass-generated binding returned
`0n` as a `bigint`.

```json
{"results":[{"T":{"@type":"/gno.PrimitiveType","value":"1024"}}]}
```

In the pinned Gno `v1.8.1-rc.1` source at
`296f29ac3a70e2110bdc84c0975aa43625b31132`, `QueryEvalJSON` marshals the
exported typed values with Amino. `TypedValue.N` is an eight-byte array
tagged `omitempty`, and `SetInt64(0)` stores eight zero bytes. Amino's
`isJSONEmpty` compares the field to its Go zero value, so it omits that
array. `Int64Type` is `1 << 10` (`1024`). Typeglass checks the type before
decoding the omission as `0n`. An explicit `N` still has to be standard
padded Base64 representing exactly eight bytes.
[Query encoding](https://github.com/gnolang/gno/blob/296f29ac3a70e2110bdc84c0975aa43625b31132/gno.land/pkg/sdk/vm/convert.go#L288)
· [Typed value and numeric storage](https://github.com/gnolang/gno/blob/296f29ac3a70e2110bdc84c0975aa43625b31132/gnovm/pkg/gnolang/values.go#L1286)
· [Primitive type constants](https://github.com/gnolang/gno/blob/296f29ac3a70e2110bdc84c0975aa43625b31132/gnovm/pkg/gnolang/types.go#L146)
· [Amino zero-value check](https://github.com/gnolang/gno/blob/296f29ac3a70e2110bdc84c0975aa43625b31132/tm2/pkg/amino/json_encode.go#L427)

## Deployment receipt

| Field | Observed value |
| --- | --- |
| Realm | `gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/catalog/v0` |
| Package status | `live` |
| Creator | `g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6` |
| Chain, block, index | `onyx-1`, `1697555`, `0` |
| Block time | `2026-12-07T21:12:03.842967155Z` |
| Transaction hash (Base64) | `6hjvARkWX8E0AQgCMH/TJK4sglXRDXP49sRYg3Z7dOQ=` |
| Receipt | `Error: null`, log `msg:0,success:true,log:,events:[]` |
| Gas used / wanted | `18249913 / 20000000` |
| Configured storage cap | `5000000ugnot` from package metadata |

The indexed deployment transaction matched the block entry and its SHA-256
digest. The receipt does not include an actual storage-deposit event.

## PowerShell replay

Run from the workspace root with Node `24.16.0` and pnpm `12.5.1`. The
RPC calls read live metadata, the indexed deployment, and both Count formats.

```powershell
$ErrorActionPreference = 'Stop'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'
$realm = 'gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/catalog/v0'

function Invoke-Onyx ([string]$method, [hashtable]$parameters) {
  $body = @{jsonrpc='2.0'; id='catalog-count'; method=$method; params=$parameters} |
    ConvertTo-Json -Depth 6 -Compress
  $reply = Invoke-RestMethod "$rpc/" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 20
  if ($reply.error -or -not $reply.result) { throw ($reply | ConvertTo-Json -Depth 8 -Compress) }
  $reply.result
}

function Read-VM ([string]$path, [string]$inputText) {
  $params = @{path=$path; data=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($inputText))}
  $base = (Invoke-Onyx 'abci_query' $params).response.ResponseBase
  if (-not $base -or $null -ne $base.Error -or -not $base.Data) { throw ($base | ConvertTo-Json -Depth 8 -Compress) }
  [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($base.Data))
}

$status = (Invoke-RestMethod "$rpc/status" -TimeoutSec 20).result
if ($status.node_info.network -cne 'onyx-1') { throw 'Unexpected chain ID' }
$meta = Read-VM 'vm/qpkgmeta_json' $realm | ConvertFrom-Json
if ($meta.path -cne $realm -or $meta.status -cne 'live' -or $meta.height -ne 1697555) {
  throw 'Unexpected catalog package metadata'
}
$hash = '6hjvARkWX8E0AQgCMH/TJK4sglXRDXP49sRYg3Z7dOQ='
$block = (Invoke-Onyx 'block' @{height=[string]$meta.height}).block
$tx = Invoke-Onyx 'tx' @{hash=$hash; prove=$false}
$bytes = [Convert]::FromBase64String($tx.tx)
$digest = [Convert]::ToBase64String([Security.Cryptography.SHA256]::HashData($bytes))
if ($block.header.chain_id -cne 'onyx-1' -or $tx.height -ne $meta.height -or
    $tx.hash -cne $hash -or $digest -cne $hash -or $tx.tx -cne $block.data.txs[$tx.index] -or
    -not [Text.Encoding]::UTF8.GetString($bytes).Contains($realm) -or
    $null -ne $tx.tx_result.ResponseBase.Error -or $tx.tx_result.ResponseBase.Log -notmatch 'msg:0,success:true,') {
  throw 'Unexpected deployment receipt'
}
$tx | Select-Object hash,height,index,tx_result | ConvertTo-Json -Depth 10 -Compress
Read-VM 'vm/qeval' "$realm.Count()"
Read-VM 'vm/qeval_json' "$realm.Count()"
```

Run the workspace checks, then generate and strictly compile the binding
under the CLI's ignored build directory. The runtime equality assertion
checks the empty-catalog state observed in this replay.

```powershell
foreach ($task in 'lint','typecheck','test','build') {
  pnpm.cmd $task
  if ($LASTEXITCODE) { throw "$task failed" }
}

$smoke = Join-Path (Resolve-Path 'packages/cli/dist').Path ('catalog-count-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $smoke | Out-Null
$binding = Join-Path $smoke 'catalog.ts'
node packages/cli/dist/bin.js generate --rpc $rpc --realm $realm --function Count --out $binding
if ($LASTEXITCODE) { throw 'Count generation failed' }

$env:TYPEGLASS_CATALOG_RPC = $rpc
$entry = Join-Path $smoke 'smoke.ts'
@'
import assert from "node:assert/strict";
import { OnyxClient } from "@typeglass/core";
import { createClient } from "./catalog.js";

const rpc = process.env.TYPEGLASS_CATALOG_RPC;
assert.ok(rpc);
const count: bigint = await createClient(new OnyxClient(rpc)).Count();
assert.equal(count, 0n);
console.log("Count() =", count, "(" + typeof count + ")");
'@ | Set-Content -LiteralPath $entry -Encoding utf8
pnpm.cmd exec tsc --strict --target ES2024 --module NodeNext --outDir (Join-Path $smoke 'js') $entry
if ($LASTEXITCODE) { throw 'Strict Count compilation failed' }
node (Join-Path $smoke 'js/smoke.js')
if ($LASTEXITCODE) { throw 'Live generated Count read failed' }
```

```text
Count() = 0n (bigint)
```

The Windows workspace passed lint, strict typecheck, all 84 tests, and build.
