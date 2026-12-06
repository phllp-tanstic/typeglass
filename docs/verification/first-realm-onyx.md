# Gate G0-3 live Onyx verification

**PASS.** At `2026-12-06T19:28:20.8638819Z`, the Onyx RPC reported chain ID `onyx-1` and height `1672775`. I reran both queries against `https://rpc.onyx.testnets.gno.land:443`. The package was live, and its `PrecisionSample() int64` result decoded exactly to `9007199254740993n`. Both query results matched the supplied evidence.

| Deployment evidence | Value |
| --- | --- |
| Source commit | `af9966d6952127ab4503e2f1834320bb32b5368d` |
| Realm path | `gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification` |
| Deployment block | `1672721` |
| Transaction hash | `v+M4zB1s1cwXxiEkmasoza8zImJCjKhtSlBBIuYx35k=` |
| Deployment CLI exit code | `0` (reported by the deployer) |
| Gas used / wanted | `3048171 / 5000000` (confirmed by the transaction receipt) |
| Configured storage deposit cap | `1000000ugnot` (reported by package metadata) |
| Actual storage deposit | Unmeasured |

The receipt returned `Error: null` and `success:true` at block `1672721`. A separate read-only `vm/qfile` query confirmed that the deployed `verification.gno` matches the implementation at `af9966d`. The original local test and toolchain evidence are in the [local verification note](first-realm-local.md).

## Observed responses

`vm/qpkgmeta_json` for the exact realm path returned:

```json
{"path":"gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification","status":"live","creator":"g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6","height":1672721,"max_deposit":"1000000ugnot"}
```

`vm/qeval_json` for `gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification.PrecisionSample()` returned:

```json
{"results":[{"T":{"@type":"/gno.PrimitiveType","value":"1024"},"N":"AQAAAAAAIAA="}]}
```

Primitive kind `1024` is `int64`. Decoding the inner `N` field from base64 produced `01 00 00 00 00 00 20 00`. In Node.js `v24.16.0`, `DataView.getBigInt64(0, true)` interpreted those bytes as a signed little-endian integer and returned exactly `9007199254740993n`. The value stayed a `bigint` throughout the equality check.

## Reproduce in PowerShell

The following read-only commands were rerun on Windows with Node.js on PATH. The helper checks HTTP, JSON-RPC, and ABCI success before decoding each response's outer base64 `Data` field.

```powershell
$ErrorActionPreference = 'Stop'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'
$realm = 'gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification'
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

$metadataJson = Invoke-OnyxQuery 'vm/qpkgmeta_json' $realm
$metadataJson
$readJson = Invoke-OnyxQuery 'vm/qeval_json' "$realm.PrecisionSample()"
$readJson

$metadata = $metadataJson | ConvertFrom-Json
$result = @(($readJson | ConvertFrom-Json).results)
if ($metadata.path -cne $realm -or $metadata.status -cne 'live' -or
    $metadata.max_deposit -cne '1000000ugnot') {
  throw "Metadata differs from the expected path, status or cap: $metadataJson"
}
if ($result.Count -ne 1 -or $result[0].T.'@type' -cne '/gno.PrimitiveType' -or
    $result[0].T.value -cne '1024' -or $result[0].N -cne 'AQAAAAAAIAA=') {
  throw "Typed result differs from the expected int64 payload: $readJson"
}

node -e 'const bytes = Buffer.from(process.argv[1], "base64"); if (bytes.length !== 8) throw new Error("Expected eight bytes"); const hex = bytes.toString("hex"); if (hex !== "0100000000002000") throw new Error("Unexpected bytes: " + hex); const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const value = view.getBigInt64(0, true); if (value !== 9007199254740993n) throw new Error("Unexpected integer"); console.log(hex.match(/../g).join(" ")); console.log(value);' $result[0].N
if ($LASTEXITCODE -ne 0) { throw "Node.js precision check failed with exit $LASTEXITCODE" }
"observedUtc=$([DateTime]::UtcNow.ToString('o'))"
```
