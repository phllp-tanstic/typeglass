# Onyx first read

Observed on 2026-12-05 UTC using PowerShell 7.6.10 on Windows.

| Check | Outcome | Evidence |
| --- | --- | --- |
| Network identity and liveness | PASS | Both status samples reported the documented chain ID `onyx-1`, and the height advanced by five blocks in about 16 seconds. |
| Signature discovery | PASS | `vm/qfuncs` returned nine public signatures for the exact deployed realm `gno.land/r/gnoland/wugnot`. |
| Typed reading | PASS | `vm/qeval_json` evaluated `TotalSupply()` and the typed payload decoded exactly to the signed 64-bit integer `2116218527`. |

## Workspace and network

After reading `AGENTS.md` and `README.md`, I ran:

```powershell
git rev-parse --show-toplevel
git status --short --branch
git remote get-url origin
```

```text
$env:USERPROFILE/Projects/typeglass
## main...origin/main
https://github.com/phllp-tanstic/typeglass.git
```

The [official Gno networks page](https://docs.gno.land/resources/gnoland-networks/) lists Onyx / Test17 at `https://rpc.onyx.testnets.gno.land:443` with expected chain ID `onyx-1`. It also documents `https://rpc.latest.testnets.gno.land:443` as the current-testnet alias. The named endpoint served all checks.

| Observation UTC | HTTP | Reported chain ID | Latest block height | Latest block timestamp UTC |
| --- | --- | --- | --- | --- |
| 2026-12-05T20:37:03.7019508Z | 200 | `onyx-1` | 1650603 | 2026-12-05T20:36:57.534597534Z |
| 2026-12-05T20:37:19.6199978Z | 200 | `onyx-1` | 1650608 | 2026-12-05T20:37:14.243134069Z |

Both responses reported `catching_up: false` and `node_info.version: "v1.0.0-rc.0"`. The restricted shell initially rejected the status request with “An attempt was made to access a socket in a way forbidden by its access permissions.” The approved PowerShell retry reached the same endpoint.

## Realm and signatures

Sent the exact package path `gno.land/r/gnoland/wugnot` as UTF-8 bytes encoded in base64 to JSON-RPC `abci_query` with path `vm/qfuncs`. The response at `2026-12-05T20:38:15.8633807Z` had HTTP 200, no JSON-RPC error, and ABCI `ResponseBase.Error: null`. The same RPC also returned deployed source via `vm/qfile`. See [JSON-RPC endpoints](https://docs.gno.land/resources/rpc-endpoints/) and [Gno's qfuncs and qfile documentation](https://docs.gno.land/users/interact-with-gnokey/).

Two entries from the decoded signature array:

```json
{"FuncName":"TotalSupply","Params":null,"Results":[{"Name":".res.0","Type":"int64","Value":""}]}
{"FuncName":"BalanceOf","Params":[{"Name":"owner","Type":"string","Value":""}],"Results":[{"Name":".res.0","Type":"int64","Value":""}]}
```

The entries supply the function name and ordered parameter and result descriptors with `Name`, `Type`, and `Value` fields. `TotalSupply` has zero inputs and one `int64` output. The sample leaves the semantics of the empty `Value` fields open. The metadata does not state read/write behavior or argument validation rules. The deployed source declares `BalanceOf(owner address)` even though the endpoint reports `string`, so signature data alone did not preserve this source-level distinction.

Proposed TypeScript mapping for the zero-argument RPC read:

```typescript
declare function TotalSupply(): Promise<bigint>
```

`Promise` represents the network request. `bigint` preserves the full signed `int64` range.

## Typed read

The deployed `wugnot.gno` returned by `vm/qfile` defines `func TotalSupply() int64 { return Token.TotalSupply() }`. The deployed dependency `gno.land/p/nt/grc20/v0/token.gno` implements that method by returning `tok.ledger.totalSupply`. The function reads the ledger's wrapped-token supply.

Sent `gno.land/r/gnoland/wugnot.TotalSupply()` to `vm/qeval_json` through the same JSON-RPC method. At `2026-12-05T20:38:18.4145700Z`, transport returned HTTP 200, the JSON-RPC response carried no top-level error, and the raw `result.response.ResponseBase` was:

```json
{
  "Error": null,
  "Data": "eyJyZXN1bHRzIjpbeyJUIjp7IkB0eXBlIjoiL2duby5QcmltaXRpdmVUeXBlIiwidmFsdWUiOiIxMDI0In0sIk4iOiJuKzRpZmdBQUFBQT0ifV19",
  "Events": null,
  "Log": "",
  "Info": ""
}
```

Base64-decoding `Data` and reading it as UTF-8 produced this exact JSON:

```json
{"results":[{"T":{"@type":"/gno.PrimitiveType","value":"1024"},"N":"n+4ifgAAAAA="}]}
```

The live payload wraps the ordered typed values in a `results` property. The [structured query documentation](https://docs.gno.land/builders/query-state-api/) illustrates a bare array and identifies primitive kind `1024` as `int64`. Base64-decoding `N` produced the eight bytes `9F EE 22 7E 00 00 00 00`. Reading those bytes as signed little-endian `System.Int64` yielded exactly **2116218527** without a floating-point conversion. This sample confirms the encoding of one positive `int64`. The live encoding of values beyond JavaScript's safe-integer range and of other integer kinds remains open.

## Reproduce in PowerShell on Windows

Run these blocks in order from the repository using a PowerShell 7 terminal. The status and query blocks below were run as written on Windows with PowerShell 7.6.10. Windows PowerShell 5.1 was not tested. The read queries use the latest state, so later heights and the supply can change.

```powershell
$ErrorActionPreference = 'Stop'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'
function Get-StatusSample {
  $http = Invoke-WebRequest -Uri "$rpc/status" -TimeoutSec 20
  $body = $http.Content | ConvertFrom-Json
  if ($http.StatusCode -ne 200 -or $body.error -or -not $body.result) { throw $http.Content }
  [pscustomobject]@{
    observedUtc = [DateTime]::UtcNow.ToString('o')
    http = [int]$http.StatusCode
    chainId = $body.result.node_info.network
    version = $body.result.node_info.version
    height = $body.result.sync_info.latest_block_height
    blockTimeUtc = $body.result.sync_info.latest_block_time
    catchingUp = $body.result.sync_info.catching_up
  }
}
$first = Get-StatusSample
$first | ConvertTo-Json
Start-Sleep -Seconds 15
$second = Get-StatusSample
$second | ConvertTo-Json
if ($first.chainId -cne 'onyx-1' -or $second.chainId -cne 'onyx-1') { throw 'Unexpected chain ID' }
if ([long]$second.height -le [long]$first.height) { throw 'Height did not advance' }
```

```powershell
$ErrorActionPreference = 'Stop'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'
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
  $http = Invoke-WebRequest -Uri "$rpc/" -Method Post -ContentType 'application/json' -Body $request -TimeoutSec 20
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

$realm = 'gno.land/r/gnoland/wugnot'
$signatures = Invoke-GnoQuery 'vm/qfuncs' $realm
$signatures.observedUtc
$signatures.text | ConvertFrom-Json |
  Where-Object { $_.FuncName -cin @('TotalSupply', 'BalanceOf') } |
  ForEach-Object { $_ | ConvertTo-Json -Depth 6 -Compress }

$source = Invoke-GnoQuery 'vm/qfile' "$realm/wugnot.gno"
$source.text -split '\r?\n' | Select-String -Pattern '^func (TotalSupply|BalanceOf)\(' -Context 0,2
$ledger = Invoke-GnoQuery 'vm/qfile' 'gno.land/p/nt/grc20/v0/token.gno'
$ledger.text -split '\r?\n' | Select-String -Pattern '^func .*TotalSupply\(' -Context 0,3

$expression = "$realm.TotalSupply()"
$read = Invoke-GnoQuery 'vm/qeval_json' $expression
$read.observedUtc
$read.raw
$read.text
$payload = $read.text | ConvertFrom-Json
$values = @($payload.results)
if ($values.Count -ne 1 -or $values[0].T.'@type' -cne '/gno.PrimitiveType' -or $values[0].T.value -cne '1024') {
  throw 'Expected one int64 result'
}
$bytes = [Convert]::FromBase64String($values[0].N)
if ($bytes.Length -ne 8) { throw 'Expected an eight-byte int64' }
[Convert]::ToHexString($bytes)
$value = [System.Buffers.Binary.BinaryPrimitives]::ReadInt64LittleEndian($bytes)
$value.GetType().FullName
$value.ToString([Globalization.CultureInfo]::InvariantCulture)
```

Typeglass can discover public signatures and decode a typed read from one live Onyx realm. Wider multi-realm verification remains open.
