# Gno address namespace ownership

**G0-10 passes for read-only Onyx authorization and local registry enforcement in address-based namespaces.** A two-account registry write test on Onyx remains pending.

## Pinned implementation and proposed registry rule

In Gno `v1.8.1-rc.1` at `296f29ac3a70e2110bdc84c0975aa43625b31132`, `MsgAddPackage.GetSigners()` identifies the creator as the transaction signer. The VM extracts the namespace from the package path and calls `IsAuthorizedAddressForNamespace(creator, namespace)` on the configured names realm. The inert activation path rechecks that permission. The names verifier permits an address namespace when the valid creator's canonical address equals the namespace. Its source also contains bootstrap, pause, and registered-name paths. This verification covers only address-based namespaces. [Signer binding](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gno.land/pkg/sdk/vm/msgs.go#L99) · [VM namespace check](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gno.land/pkg/sdk/vm/keeper.go#L577) · [Activation recheck](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gno.land/pkg/sdk/vm/keeper_inert.go#L262) · [Names verifier](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/examples/gno.land/r/sys/names/verifier.gno#L226) · [Gno package namespaces](https://docs.gno.land/resources/gno-packages/#namespaces)

The keeper reads the metadata `creator` from the stored manifest's `[addpkg]` section. This is the package's recorded deployer. The keeper can also use that value as the existing package's owner of record for private redeployment. Namespace ownership is a distinct check that the names realm evaluates against the address and namespace. [Package metadata and owner-of-record implementation](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gno.land/pkg/sdk/vm/keeper_inert.go#L596) · [Manifest configuration](https://docs.gno.land/resources/configuring-gno-projects/#addpkg)

A separate registry realm can authenticate a direct user with `cur.IsCurrent()` and `cur.Previous().IsUserCall()`, derive the publisher from `cur.Previous().Address()`, and compare that address with the complete namespace segment of the requested realm path. The public `gno.land/r/sys/names.IsAuthorizedAddressForNamespace` predicate can additionally check current deployment policy for that authenticated publisher. The address comparison remains an independent requirement for an address-only registry because the system verifier allows calls before enablement.

Package existence is a separate input. An off-chain client or trusted admission step can use `vm/qpkgmeta_json` to verify the exact path and `status: "live"`. This ABCI endpoint is exposed through RPC. The pinned realm APIs inspected here expose no generic package-metadata call inside Gno. `chain.PackageAddress(path)` derives an address and gives no existence proof. The local registry models trusted admission with a fixture allowlist keyed by exact path, and independently authorizes the runtime caller on every publish and update. [Public names API](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/examples/gno.land/r/sys/names/verifier.gno#L70) · [Package address implementation](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gnovm/stdlibs/chain/address.gno#L13) · [Gno realm security guidance](https://docs.gno.land/resources/gno-security-guide/)

## Onyx read-only evidence

At `2026-12-06T20:47:42.6342113Z`, the official RPC had reported chain `onyx-1` and sampled height `1674045`. Its names verifier parameter returned `gno.land/r/sys/names`, with enablement true and pause false. The verifier returned true for the Typeglass namespace address and false for the second public testnet address from the Adena deposit evidence. These were read-only evaluations of the predicate. [Recorded deployment](first-realm-onyx.md) · [Second address provenance](onyx-adena-deposit.md)

```json
{"path":"gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification","status":"live","creator":"g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6","height":1672721,"max_deposit":"1000000ugnot"}
{"enabled":true,"paused":false,"ownerAllowed":true,"otherAllowed":false}
```

The live manifest contained `[addpkg].creator = "g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6"`, matching the metadata, the recorded deployer, and the address segment in the realm path. The verifier encoded true as a typed bool with `N: "AQAAAAAAAAA="` and false as a typed bool with no `N` field.

### Reproduce the read-only queries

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


$owner = 'g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6'
$other = 'g15ygc93p8uhne9nm2cj2l276rzfl0e00ryy65dv'
$realm = "gno.land/r/$owner/verification"
$metadataJson = Invoke-OnyxQuery 'vm/qpkgmeta_json' $realm
$metadataJson
$metadata = $metadataJson | ConvertFrom-Json
if ($metadata.status -cne 'live' -or $metadata.path -cne $realm -or
    $metadata.creator -cne $owner -or $metadata.height -ne 1672721) {
  throw 'Unexpected Typeglass package metadata'
}
Invoke-OnyxQuery 'vm/qfile' "$realm/gnomod.toml"
$namesJson = Invoke-OnyxQuery 'params/vm:p:sysnames_pkgpath' ''
$namesJson
$names = $namesJson | ConvertFrom-Json
if ($names -cne 'gno.land/r/sys/names') { throw 'Unexpected names verifier' }

function Read-OnyxBool ([string]$expression) {
  $json = Invoke-OnyxQuery 'vm/qeval_json' "$names.$expression"
  Write-Host $json
  $values = @(($json | ConvertFrom-Json).results)
  if ($values.Count -ne 1 -or $values[0].T.'@type' -cne '/gno.PrimitiveType' -or $values[0].T.value -cne '4') {
    throw "Expected bool for $expression"
  }
  switch -CaseSensitive ($values[0].N) {
    'AQAAAAAAAAA=' { $true }
    { [string]::IsNullOrEmpty($_) -or $_ -ceq 'AAAAAAAAAAA=' } { $false }
    default { throw "Unexpected bool encoding for $expression" }
  }
}

$enabled = Read-OnyxBool 'IsEnabled()'
$paused = Read-OnyxBool 'IsPaused()'
$ownerAllowed = Read-OnyxBool ('IsAuthorizedAddressForNamespace(address("{0}"), "{0}")' -f $owner)
$otherAllowed = Read-OnyxBool ('IsAuthorizedAddressForNamespace(address("{0}"), "{1}")' -f $other,$owner)
[ordered]@{ enabled=$enabled; paused=$paused; ownerAllowed=$ownerAllowed; otherAllowed=$otherAllowed } |
  ConvertTo-Json -Compress
if (-not $enabled -or $paused -or -not $ownerAllowed -or $otherAllowed) {
  throw 'Unexpected Onyx namespace policy'
}
[DateTime]::UtcNow.ToString('o')
```

## Local two-account test

`TestTwoAccountManifestAuthorization` passed on the pinned native Windows toolchain. Format, test, and lint each exited `0`.

| Operation | Fixture result |
| --- | --- |
| Other account publishes first | Rejected. The exact path remained without a manifest record. |
| Owner publishes | Accepted. The record stored the runtime caller and manifest `v1`. |
| Other account updates | Rejected. The publisher and manifest `v1` both remained intact. |
| Owner updates | Accepted. The record kept the owner and stored manifest `v2`. |

The fixture uses two deterministic local user frames. The allowlist supplies the existing-realm premise, which is verified independently for the Typeglass target by the live read-only queries.

The smallest live follow-up is to admit one existing address-based realm in a testnet registry and use its funded owner and one funded non-owner. Attempt the non-owner publish, owner publish, non-owner update, and owner update in that order. Query the stored record after each operation to confirm, respectively, absence, the owner and initial manifest, preservation of that record, and the owner's updated manifest.

### Reproduce the local test

```powershell
$ErrorActionPreference = 'Stop'
$toolchains = Join-Path $env:LOCALAPPDATA 'Typeglass\toolchains'
$env:GNOROOT = Join-Path $toolchains 'gno-v1.8.1-rc.1'
$gno = Join-Path $toolchains 'gno-v1.8.1-rc.1-bin\gno.exe'
& $gno version
if ($LASTEXITCODE -ne 0) { throw 'Gno version check failed' }

$fixture = Join-Path ([IO.Path]::GetTempPath()) ("typeglass-g10-$([guid]::NewGuid())")
[void][IO.Directory]::CreateDirectory($fixture)
$fixture
@'
module = "gno.land/r/dev/registrychecks"
gno = "0.9"
'@ | Set-Content -LiteralPath (Join-Path $fixture 'gnomod.toml') -Encoding utf8
@'
package registrychecks

import "strings"

type manifestRecord struct {
	publisher address
	manifest  string
}

var eligibleRealms = make(map[string]bool)
var records = make(map[string]manifestRecord)

func authorize(path string, rlm realm) address {
	if !rlm.IsCurrent() || !rlm.Previous().IsUserCall() {
		panic("direct user call required")
	}
	caller := rlm.Previous().Address()
	parts := strings.Split(path, "/")
	if len(parts) < 4 || parts[0] != "gno.land" || parts[1] != "r" ||
		!caller.IsValid() || parts[2] != caller.String() {
		panic("caller does not own address namespace")
	}
	if !eligibleRealms[path] {
		panic("realm is not eligible")
	}
	return caller
}

func Publish(cur realm, path, manifest string) {
	caller := authorize(path, cur)
	if _, exists := records[path]; exists {
		panic("manifest already published")
	}
	records[path] = manifestRecord{publisher: caller, manifest: manifest}
}

func Update(cur realm, path, manifest string) {
	caller := authorize(path, cur)
	if record, exists := records[path]; !exists || record.publisher != caller {
		panic("manifest publisher mismatch")
	}
	records[path] = manifestRecord{publisher: caller, manifest: manifest}
}
'@ | Set-Content -LiteralPath (Join-Path $fixture 'registrychecks.gno') -Encoding utf8
@'
package registrychecks

import (
	"chain"
	"testing"
)

func TestTwoAccountManifestAuthorization(cur realm, t *testing.T) {
	owner := chain.PackageAddress("gno.land/r/dev/localowner")
	other := chain.PackageAddress("gno.land/r/dev/localother")
	if owner == other || !owner.IsValid() || !other.IsValid() {
		t.Fatal("expected two distinct local addresses")
	}
	path := "gno.land/r/" + owner.String() + "/verification"
	// Stand-in for the registry's trusted live-package input.
	eligibleRealms[path] = true

	testing.SetRealm(testing.NewUserRealm(other))
	assertDenied(t, path, "caller does not own address namespace", func() {
		Publish(cross(cur), path, "unauthorized")
	})

	testing.SetRealm(testing.NewUserRealm(owner))
	Publish(cross(cur), path, "v1")
	if got := records[path]; got.publisher != owner || got.manifest != "v1" {
		t.Fatalf("owner publication missing: %v", got)
	}

	testing.SetRealm(testing.NewUserRealm(other))
	assertDenied(t, path, "caller does not own address namespace", func() {
		Update(cross(cur), path, "unauthorized")
	})

	testing.SetRealm(testing.NewUserRealm(owner))
	Update(cross(cur), path, "v2")
	if got := records[path]; got.publisher != owner || got.manifest != "v2" {
		t.Fatalf("owner update missing: %v", got)
	}
}

func assertDenied(t *testing.T, path, want string, call func()) {
	t.Helper()
	before, existed := records[path]
	var didPanic any
	didAbort := revive(func() {
		defer func() { didPanic = recover() }()
		call()
	})
	if didAbort != want && didPanic != want {
		t.Fatalf("expected %q, got abort %v and panic %v", want, didAbort, didPanic)
	}
	after, exists := records[path]
	if exists != existed || after != before {
		t.Fatalf("rejected call changed stored record: before=%v after=%v", before, after)
	}
}
'@ | Set-Content -LiteralPath (Join-Path $fixture 'registrychecks_test.gno') -Encoding utf8

Push-Location -LiteralPath $fixture
try {
  & $gno fmt -w .
  $formatExit = $LASTEXITCODE
  "formatExit=$formatExit"
  & $gno test -v .
  $testExit = $LASTEXITCODE
  "testExit=$testExit"
  & $gno lint .
  $lintExit = $LASTEXITCODE
  "lintExit=$lintExit"
  if ($formatExit -ne 0 -or $testExit -ne 0 -or $lintExit -ne 0) {
    throw 'Local registry checks failed'
  }
} finally {
  Pop-Location
}
```
