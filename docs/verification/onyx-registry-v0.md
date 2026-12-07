# Registry v0 two-account verification on Onyx

Verification is complete on `onyx-1`. The owner published and updated the
manifest in committed transactions. The second account's publish and update
rejections were observed in unsigned live Onyx simulations.

## Deployment receipt

| Field | Observed value |
| --- | --- |
| RPC | `https://rpc.onyx.testnets.gno.land:443` |
| Registry | `gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/registry/v0` |
| Manifest target | `gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification` |
| Deployment block and index | `1696704`, index `0` |
| Block time | `2026-12-07T20:18:11.737001247Z` |
| Transaction hash (Base64) | `V4ySTl98GqkCZcK1v6Tb9MaYx6ZZOmXMKhrqJQ/fmzY=` |
| Receipt | `Error: null`, log `msg:0,success:true,log:,events:[]` |
| Gas used / wanted | `30139090 / 35000000` |
| Deployment storage cap | `5000000ugnot` from live package metadata |

The indexed transaction bytes matched the block entry and its SHA-256 digest.
Package metadata reported both paths as live under the same creator. The
registry's live `vm/qfuncs` response matched the [seven-argument write
contract](../../gno/r/registry/README.md#publish-and-update), and the target
listed `PrecisionSample() int64`. The empty lookup succeeded through
`vm/qeval_json` with the Gno string type tag. The receipt supplies gas use.
The storage cap comes from package metadata.

## Verification results

The initial Lookup for the Typeglass verification realm returned
`{"v":1,"data":null,"next":null}`.

| Operation | Block | Transaction hash (Base64) | CLI exit | Gas used | Network fee | Storage deposit | Total |
| --- | ---: | --- | ---: | ---: | --- | --- | --- |
| Owner `Publish` | `1697123` | `b5zw96lo1jvVGOVUVTAdqA9xi9OdgpUveUijIUFryFc=` | `0` | `14082946` | `15000ugnot` | `64600ugnot` for 646 bytes | `79600ugnot` |
| Owner `Update` | `1697232` | `M5AbBDQWG2RpmTHAwUAM7936wek3rXJdQuCkYHYVQb4=` | `0` | `14156466` | `15000ugnot` | `300ugnot` for 3 additional bytes | `15300ugnot` |

Both indexed receipts matched their committed block entries, reported
`Error: null` and `msg:0,success:true,log:,events:[]`, and included a
`/tm.StorageDepositEvent` for the registry. The committed transactions each
requested `15000000` gas. The CLI exit codes are from the operator's runs.

| Step | Evidence | Observed Lookup after the operation |
| --- | --- | --- |
| 1. Second-account `Publish` | Unsigned live Onyx simulation returned `caller does not own address namespace`. | `{"v":1,"data":null,"next":null}` |
| 2. Owner `Publish` | Committed receipt. | Description `Typeglass verification realm for exact int64 reads`. |
| 3. Second-account `Update` | Unsigned live Onyx simulation returned `caller does not own address namespace`. | Byte-for-byte identical to the original published manifest from step 2. |
| 4. Owner `Update` | Committed receipt. | Description `Typeglass verification realm for lossless int64 reads`. |

The operator recorded both simulation responses and their subsequent Lookups.
The second-account checks have simulation evidence only. The read-only replay
below independently verified both owner receipts and the current Lookup.
The current manifest preserved the publisher and the `PrecisionSample`
metadata from the original publish.

### Reproduce the receipt and current Lookup checks

Run this from the repository root in PowerShell. It uses the public Onyx RPC
for indexed receipts and block entries, then runs the existing read-only
Lookup. The historical Lookup and simulation observations are recorded above.

```powershell
$ErrorActionPreference = 'Stop'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'
$owner = 'g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6'
$registry = "gno.land/r/$owner/registry/v0"

function Invoke-OnyxRead ([string]$method, [hashtable]$parameters) {
  $body = @{jsonrpc='2.0'; id='typeglass-registry-results'; method=$method; params=$parameters} |
    ConvertTo-Json -Depth 5 -Compress
  $reply = Invoke-RestMethod "$rpc/" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 20
  if ($reply.error -or -not $reply.result) { throw ($reply | ConvertTo-Json -Depth 10 -Compress) }
  $reply.result
}

foreach ($sample in @(
  @{operation='Publish'; hash='b5zw96lo1jvVGOVUVTAdqA9xi9OdgpUveUijIUFryFc='; height='1697123'; gas='14082946'; bytes='646'; deposit='64600ugnot'},
  @{operation='Update'; hash='M5AbBDQWG2RpmTHAwUAM7936wek3rXJdQuCkYHYVQb4='; height='1697232'; gas='14156466'; bytes='3'; deposit='300ugnot'}
)) {
  $tx = Invoke-OnyxRead 'tx' @{hash=$sample.hash; prove=$false}
  $block = (Invoke-OnyxRead 'block' @{height=$sample.height}).block
  $base = $tx.tx_result.ResponseBase
  $data = [Convert]::FromBase64String($tx.tx)
  $digest = [Convert]::ToBase64String([Security.Cryptography.SHA256]::HashData($data))
  $storage = @($base.Events | Where-Object { $_.'@type' -ceq '/tm.StorageDepositEvent' -and $_.pkg_path -ceq $registry })
  if ($block.header.chain_id -cne 'onyx-1' -or $tx.height -cne $sample.height -or $tx.hash -cne $sample.hash -or
      $digest -cne $sample.hash -or $tx.tx -cne $block.data.txs[$tx.index] -or
      $null -ne $base.Error -or $base.Log -notmatch 'msg:0,success:true,' -or
      $tx.tx_result.GasUsed -cne $sample.gas -or $tx.tx_result.GasWanted -cne '15000000' -or
      $storage.Count -ne 1 -or $storage[0].bytes_delta -cne $sample.bytes -or $storage[0].fee_delta -cne $sample.deposit) {
    throw "Receipt did not match the expected $($sample.operation) transaction"
  }
  [ordered]@{
    operation=$sample.operation; height=$tx.height; index=$tx.index; gasUsed=$tx.tx_result.GasUsed
    bytes=$storage[0].bytes_delta; storageDeposit=$storage[0].fee_delta
  } | ConvertTo-Json -Compress
}

$raw = & ./docs/verification/onyx-registry-preview.ps1 -Action Lookup
$manifest = ($raw | ConvertFrom-Json).data
$description = @($manifest.descriptions | Where-Object { $_.target -ceq 'PrecisionSample' })
if ($manifest.publisher -cne $owner -or
    $manifest.description -cne 'Typeglass verification realm for lossless int64 reads' -or
    $description.Count -ne 1 -or
    $description[0].description -cne 'Returns an exact int64 above the JavaScript safe integer range') {
  throw "Current Lookup did not match the updated manifest: $raw"
}
$raw
```

Compact excerpts from the replay. The final line shows the relevant fields
from the current Lookup's `data` object.

```jsonl
{"operation":"Publish","height":"1697123","index":1,"gasUsed":"14082946","bytes":"646","storageDeposit":"64600ugnot"}
{"operation":"Update","height":"1697232","index":2,"gasUsed":"14156466","bytes":"3","storageDeposit":"300ugnot"}
{"publisher":"g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6","description":"Typeglass verification realm for lossless int64 reads","descriptions":[{"target":"PrecisionSample","description":"Returns an exact int64 above the JavaScript safe integer range"}]}
```

## Historical accounts and preview limits

| Role | Account | Spendable balance observed at 20:23 UTC |
| --- | --- | ---: |
| Namespace owner | `typeglass-onyx` in `%APPDATA%\gno`, address `g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6` | `95358000ugnot` |
| Second account | Existing Adena test wallet, address `g15ygc93p8uhne9nm2cj2l276rzfl0e00ryy65dv` | `199781856ugnot` |

The four previews each request `10000000` gas, set a network fee of
`10000ugnot` and a storage-deposit cap of `1000000ugnot`, and attach zero
funds. The fee matches the observed Onyx gas price of `1ugnot` per 1,000 gas.
These were the limits in the unsigned previews. The committed owner write
costs are in the results above.

## Historical preview and read commands

Run from the repository root in PowerShell with the
[pinned Windows toolchain](windows-gno-toolchain.md).

```powershell
& ./docs/verification/onyx-registry-preview.ps1 -Action Receipt
& ./docs/verification/onyx-registry-preview.ps1 -Action Lookup
$previews = & ./docs/verification/onyx-registry-preview.ps1 -Action Preview
$previews
```

The preview uses `gnokey maketx call -broadcast=false` with the public address
passed as `-master` to populate the unsigned caller field. It needs no key store
and checks that each result has `signatures: null` and the exact caps and
arguments. Keep the deployment key in its existing gnokey store and the
second account in its existing Adena store.

For an Adena review of steps 1 and 3, use the connected Gno app on the official
Onyx network and select the second account above. Use the corresponding
preview's message as the source for the wallet request. The following
PowerShell builds the requests for inspection. It does not call the wallet.

```powershell
foreach ($index in 0, 2) {
  $preview = $previews[$index] | ConvertFrom-Json
  $msg = $preview.transaction.msg[0]
  @{
    networkInfo = @{ chainId = $preview.chainId; rpcUrl = 'https://rpc.onyx.testnets.gno.land:443' }
    messages = @(@{
      type = $msg.'@type'
      value = @{
        caller = $msg.caller
        pkg_path = $msg.pkg_path
        func = $msg.func
        args = $msg.args
        send = $msg.send
        max_deposit = $msg.max_deposit
      }
    })
  } | ConvertTo-Json -Depth 8
}
```

Adena's `DoContract` opens an approval and broadcasts if approved. Its
documented input has no fee override and does not specify whether it preserves
`max_deposit`. Check both against the unsigned preview before any approval.
If Adena returns the namespace error during simulation, record it as a
simulation rejection and run Lookup. A wallet-side rejection has no
confirmed transaction receipt.
[Adena transaction request reference](https://docs.adena.app/integrations/transactions/sign-and-send-a-transaction)

## Original expected sequence for the unsigned previews

Run the read-only Lookup command above after each operation. For a submitted
transaction, wait for its Onyx result before comparing the lookup. Save each
raw envelope so the rejection checks can compare it byte for byte.

| Step | Caller and operation | Expected execution and subsequent Lookup |
| --- | --- | --- |
| 1 | Second account `Publish` | Registry rejects with `caller does not own address namespace`. Lookup matches the initial empty envelope. |
| 2 | Owner `Publish` | Succeeds. Lookup has the verification realm and owner, realm description `Typeglass Onyx precision verification`, and the `PrecisionSample` description `Returns an exact int64 above the JavaScript safe integer limit.` |
| 3 | Second account `Update` | Registry rejects with the same namespace error. Lookup matches the entire step 2 envelope. |
| 4 | Owner `Update` | Succeeds. Lookup contains the same realm and owner, realm description `Typeglass Onyx precision verification updated`, and the `PrecisionSample` description `Returns the exact int64 9007199254740993.` |

For steps 2 and 4, the returned envelope has `v: 1` and `next: null`. Its
`data` has `riskFlags: ["experimental"]` and empty `units`,
`suggestedWidgets`, and `functionRiskFlags` arrays. The verified target
function is a read, so the write inputs leave its function risk flags empty.
