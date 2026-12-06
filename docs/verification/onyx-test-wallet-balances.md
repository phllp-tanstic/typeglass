# G0-11 Onyx test wallet balances

**PASS.** Both public addresses had positive spendable native balances on `onyx-1`. Their combined spendable balance was **299587856ugnot (299.587856 testnet GNOT)**, exceeding the `100000000ugnot` threshold by `199587856ugnot`. The shortfall was `0ugnot`.

The replay completed at `2026-12-06T20:54:29.5272503Z` using native Windows `gnokey v1.8.1-rc.1` and `https://rpc.onyx.testnets.gno.land:443`. The RPC status reported chain ID `onyx-1` and height `1674153` at the start of the balance checks.

| Wallet | Public address | Bank balance | Spendable GNOT |
| --- | --- | ---: | ---: |
| Deployment | `g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6` | `99806000ugnot` | `99806000ugnot` (99.806000 GNOT) |
| Adena test | `g15ygc93p8uhne9nm2cj2l276rzfl0e00ryy65dv` | `199781856ugnot` | `199781856ugnot` (199.781856 GNOT) |

The `bank/balances/<address>` output agreed with each `bank/spendable/<address>` breakdown, which reported an empty `locked` field. The sum uses only the native `ugnot` in the `spendable` entries. Wrapped tokens and storage deposits are excluded from this sum.

## Reproduce in PowerShell

The following read-only commands use the executable from the [Windows toolchain note](windows-gno-toolchain.md). The sum and threshold comparison use integer `bigint` values in `ugnot`.

```powershell
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'Typeglass\toolchains'
$gnokey = Join-Path $root 'gno-v1.8.1-rc.1-bin\gnokey.exe'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'
$wallets = [ordered]@{
  Deployment = 'g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6'
  Adena = 'g15ygc93p8uhne9nm2cj2l276rzfl0e00ryy65dv'
}
& $gnokey version
if ($LASTEXITCODE -ne 0) { throw 'gnokey version failed' }
$status = (Invoke-RestMethod -Uri "$rpc/status" -TimeoutSec 20).result
if ($status.node_info.network -cne 'onyx-1') { throw 'Unexpected chain ID' }
"chain=$($status.node_info.network) height=$($status.sync_info.latest_block_height)"

function Invoke-BankQuery ([string]$path) {
  $output = & $gnokey query $path -remote $rpc
  if ($LASTEXITCODE -ne 0) { throw "Query failed for $path" }
  $data = [regex]::Match(($output -join [Environment]::NewLine), '(?ms)^data:\s*(?<json>.+)$')
  if (-not $data.Success) { throw "Missing query data for $path" }
  $data.Groups['json'].Value | ConvertFrom-Json
}

function Get-Ugnot ([string]$coins) {
  $coin = [regex]::Match($coins, '(?:^|,)([0-9]+)ugnot(?:,|$)')
  if ($coin.Success) { [bigint]::Parse($coin.Groups[1].Value) } else { [bigint]0 }
}

$combined = [bigint]0
$bothFunded = $true
foreach ($wallet in $wallets.GetEnumerator()) {
  $balance = Invoke-BankQuery "bank/balances/$($wallet.Value)"
  $details = Invoke-BankQuery "bank/spendable/$($wallet.Value)"
  if ($balance -cne $details.coins) { throw "Balance changed between queries for $($wallet.Key)" }
  $spendable = Get-Ugnot $details.spendable
  $combined += $spendable
  $bothFunded = $bothFunded -and ($spendable -gt 0)
  [ordered]@{
    wallet = $wallet.Key
    address = $wallet.Value
    bankBalance = $balance
    locked = $details.locked
    spendableUgnot = $spendable.ToString()
  } | ConvertTo-Json -Compress
}
$target = [bigint]100000000
$shortfall = if ($combined -lt $target) { $target - $combined } else { [bigint]0 }
[ordered]@{
  observedUtc = [DateTime]::UtcNow.ToString('o')
  bothFunded = $bothFunded
  combinedUgnot = $combined.ToString()
  thresholdUgnot = $target.ToString()
  shortfallUgnot = $shortfall.ToString()
  outcome = if ($bothFunded -and $shortfall -eq 0) { 'PASS' } else { 'FAIL' }
} | ConvertTo-Json -Compress
```
