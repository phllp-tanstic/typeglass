# G0-7 Adena deposit on Onyx

**PASS.** The Typeglass browser test sent a successful `wugnot.Deposit` transaction through Adena. The official Onyx RPC returned the transaction in block `1673436`, and the block header reported chain ID `onyx-1`. I verified that the indexed transaction bytes match the block entry and hash.

| Evidence | Observed |
| --- | --- |
| Transaction hash (hex) | `86ff8bf3f7698071043a5d4aa1963b0ac32a4f8ab7445349dda76d0483d2574a` |
| Realm and function | `gno.land/r/gnoland/wugnot` · `Deposit()` |
| Caller | `g15ygc93p8uhne9nm2cj2l276rzfl0e00ryy65dv` |
| Attached funds | `1000ugnot` |
| Mint | `1000` wugnot to the caller |
| Gas used / wanted | `10039962 / 11043925` |
| Network fee | `11044ugnot` |
| Storage deposit | `206100ugnot` for a `2061`-byte storage increase |

The test operator reported that Adena showed both the network fee and storage deposit in its approval screen before signing. The fixed page estimate of `5000ugnot` understated the recorded network fee by `6044ugnot`. Browser origin and approval-screen details come from the operator's observation. The receipt verifies the transaction and its on-chain effects.

## Receipt excerpts

The read-only replay completed its RPC checks at `2026-12-06T20:13:01.5162379Z`.

Block header projection:

```json
{"chain_id":"onyx-1","height":"1673436","time":"2026-12-06T20:09:20.904118027Z"}
```

Decoded transaction projection:

```json
{"msg":[{"@type":"/vm.m_call","caller":"g15ygc93p8uhne9nm2cj2l276rzfl0e00ryy65dv","send":"1000ugnot","max_deposit":"","pkg_path":"gno.land/r/gnoland/wugnot","func":"Deposit"}],"fee":{"gas_wanted":"11043925","gas_fee":"11044ugnot"}}
```

The receipt had `Error: null` and `Log: "msg:0,success:true,log:,events:[]"`. The empty `from` in the GRC20 transfer event identifies a mint. The recipient matches the transaction caller.

```json
{"@type":"/tm.Event","type":"Transfer","attrs":[{"key":"token","value":"gno.land/r/gnoland/wugnot.wugnot.0000000"},{"key":"from","value":""},{"key":"to","value":"g15ygc93p8uhne9nm2cj2l276rzfl0e00ryy65dv"},{"key":"value","value":"1000"}],"pkg_path":"gno.land/p/nt/grc20/v0"}
{"@type":"/tm.StorageDepositEvent","bytes_delta":"2061","fee_delta":"206100ugnot","pkg_path":"gno.land/r/gnoland/wugnot"}
```

## Reproduce in PowerShell

The commands use the public RPC and decode the public transaction bytes locally with the pinned toolchain. The decoder uses the Go and Gno paths recorded in the [Windows toolchain note](windows-gno-toolchain.md).

```powershell
$ErrorActionPreference = 'Stop'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'
$hash = '86ff8bf3f7698071043a5d4aa1963b0ac32a4f8ab7445349dda76d0483d2574a'
$hashBase64 = [Convert]::ToBase64String([Convert]::FromHexString($hash))

function Invoke-OnyxRpc ([string]$method, [hashtable]$params) {
  $body = @{ jsonrpc = '2.0'; id = 'typeglass-g0-7'; method = $method; params = $params } |
    ConvertTo-Json -Compress -Depth 5
  $reply = Invoke-RestMethod -Uri "$rpc/" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 20
  if ($reply.error -or -not $reply.result) { throw ($reply | ConvertTo-Json -Depth 12 -Compress) }
  $reply.result
}

$tx = Invoke-OnyxRpc 'tx' @{ hash = $hashBase64; prove = $false }
$block = Invoke-OnyxRpc 'block' @{ height = [string]$tx.height }
$header = $block.block.header
$txBytes = [Convert]::FromBase64String($tx.tx)
$computedHash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($txBytes))
if ($computedHash -ine $hash -or $tx.hash -cne $hashBase64 -or
    $tx.height -ne '1673436' -or $header.height -ne '1673436' -or
    $header.chain_id -cne 'onyx-1' -or $block.block.data.txs[[int]$tx.index] -cne $tx.tx) {
  throw 'Transaction or block identity mismatch'
}

$receipt = $tx.tx_result
if ($null -ne $receipt.ResponseBase.Error -or $receipt.ResponseBase.Log -notmatch 'msg:0,success:true' -or
    $receipt.GasUsed -ne '10039962' -or $receipt.GasWanted -ne '11043925') {
  throw 'Unexpected transaction receipt'
}
$header | Select-Object chain_id,height,time | ConvertTo-Json -Compress
$receipt | ConvertTo-Json -Depth 12 -Compress
"observedUtc=$([DateTime]::UtcNow.ToString('o'))"

# Decode public transaction bytes with the verified local Gno source checkout.
$toolchains = Join-Path $env:LOCALAPPDATA 'Typeglass\toolchains'
$source = Join-Path $toolchains 'gno-v1.8.1-rc.1'
$go = Join-Path $toolchains 'go1.25.14\go\bin\go.exe'
$env:GOTOOLCHAIN = 'local'
$env:CGO_ENABLED = '0'
$env:GOCACHE = Join-Path $toolchains 'go-build-cache'
$env:GOMODCACHE = Join-Path $toolchains 'go-module-cache'
$decoder = Join-Path ([IO.Path]::GetTempPath()) ("typeglass-decode-$([guid]::NewGuid()).go")
@'
package main

import (
	"encoding/base64"
	"fmt"
	"os"

	_ "github.com/gnolang/gno/gno.land/pkg/sdk/vm"
	"github.com/gnolang/gno/tm2/pkg/amino"
	_ "github.com/gnolang/gno/tm2/pkg/crypto/secp256k1"
	"github.com/gnolang/gno/tm2/pkg/std"
)

func main() {
	data, err := base64.StdEncoding.DecodeString(os.Args[1])
	if err != nil {
		panic(err)
	}
	var tx std.Tx
	amino.MustUnmarshal(data, &tx)
	fmt.Println(string(amino.MustMarshalJSON(struct {
		Messages []std.Msg `json:"msg"`
		Fee      std.Fee   `json:"fee"`
	}{tx.Msgs, tx.Fee})))
}
'@ | Set-Content -LiteralPath $decoder -Encoding utf8

Push-Location -LiteralPath $source
try {
  $decodedJson = & $go run -mod=readonly $decoder $tx.tx
  if ($LASTEXITCODE -ne 0) { throw 'Amino decode failed' }
  $decodedJson
} finally {
  Pop-Location
  Remove-Item -LiteralPath $decoder
}
```
