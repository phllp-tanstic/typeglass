# Gno caller and payable checks

| Gate | Outcome |
| --- | --- |
| G0-8 | **PASS for estimate availability.** The Adena approval-screen screenshot shows a network fee and storage deposit that both match the confirmed receipt. |
| G0-9 | **PASS locally.** Direct user calls with the required funds succeeded, identity followed the runtime caller, and rejected calls preserved the fixture's application state. |

## G0-8 fee evidence

| Flow | Before submission | Confirmed evidence |
| --- | --- | --- |
| Typeglass `addpkg` | The operator reported a signed `gnokey` simulation. The simulation figures were outside the saved evidence. The earlier proposal used a `5000000` gas limit and a `5000ugnot` network fee based on the observed gas-price floor. | Block `1672721` records `3048171` gas used and `5000000` gas wanted, which matches the proposed limit. The metadata's `1000000ugnot` is the configured storage cap. The actual storage charge and the transaction's final fee are outside the recorded deployment evidence. |
| Browser `wugnot.Deposit` | The user-supplied Adena approval-screen screenshot shows `11044ugnot` network fee and `206100ugnot` storage deposit before signing. The page showed a fixed `5000ugnot` fee estimate. | Block `1673436` records `11044ugnot` in network fees, `206100ugnot` for storage, and `10039962` of `11043925` gas used. The page estimate fell short by `6044ugnot`. Both screenshot amounts match the confirmed receipt. |

The signed `gnokey` simulation estimates cost before broadcast. The pinned CLI signs before it enters the simulation path. Adena's approval screen supplies the pre-sign view required by G0-8. The original signed simulation output would allow a separate numeric comparison for `addpkg`. [Deployment evidence](first-realm-onyx.md) · [Adena deposit evidence](onyx-adena-deposit.md) · [Pinned gnokey signing and simulation](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/tm2/pkg/crypto/keys/client/maketx.go#L253-L320) · [Gno gas estimation](https://docs.gno.land/resources/gas-fees/)

## G0-9 caller and payment policy

The fixture is a temporary realm with a deliberately exact price of `1000ugnot`. It checks the VM-supplied current frame with `cur.IsCurrent()`, derives the immediate caller from `cur.Previous().Address()`, and checks `cur.Previous().IsUserCall()` before reading `unsafe.OriginSend().AmountOf("ugnot")`. `OriginSend()` reads the transaction's original coin envelope. The direct-user predicate and `runtime.AssertOriginCall()` constrain when the realm may use that envelope. Both gates and the amount check precede application writes. [Gno realm security guidance](https://docs.gno.land/resources/gno-security-guide/#55-isuser-for-payment-guards) · [Effective Gno payment guidance](https://docs.gno.land/resources/effective-gno/) · [Pinned current-frame implementation](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gnovm/pkg/gnolang/uverse.go#L596) · [Pinned user-call predicate](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gnovm/stdlibs/chain/runtime/frame.gno#L105) · [Pinned origin-call guard](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gnovm/stdlibs/chain/runtime/native.go#L9) · [Pinned coin-envelope API](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gnovm/stdlibs/chain/runtime/unsafe/unsafe.gno#L64)

| Local test | Observed result |
| --- | --- |
| `TestDirectUserUsesRuntimeIdentity` | Two simulated direct user frames each succeeded with `1000ugnot`. The recorded caller followed each frame and the total credit increased by exactly `2000`. |
| `TestRejectCodeRealmWithValidFunds` | A simulated code realm with `1000ugnot` hit the direct-user guard. The last caller and credit total stayed at their values from the preceding successful call. |
| `TestRejectInvalidFundsWithoutStateChange` | Missing funds, `999ugnot`, `1001ugnot`, and `1000uother` each hit the amount guard. Both stored fields preserved their pre-call values in every case. |

The native Windows `v1.8.1-rc.1` run passed all three tests. Format, test, and lint each exited `0`. The fixtures use deterministic local addresses, `testing.SetRealm` with `NewUserRealm` or `NewCodeRealm`, and `testing.SetOriginSend`. The assertions catch a rejected call and compare both application fields afterward. [Pinned test context helpers](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gnovm/tests/stdlibs/testing/context_testing.gno#L65)

The existing Onyx receipt establishes a successful live direct `wugnot.Deposit` and a mint to its caller. The exact-price fixture tests an application policy locally. Live rejection, bank-balance rollback, and the production `MsgRun` rejection path remain unverified by this run. The pinned origin-call implementation checks the message entry path and call boundaries, and the test VM uses a frame-count test double for that guard. [Live deposit receipt](onyx-adena-deposit.md) · [Pinned test VM implementation](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gnovm/tests/stdlibs/chain/runtime/testing_runtime.go#L29)

## Reproduce the local tests in PowerShell

The following block ran with the paths from the [Windows toolchain note](windows-gno-toolchain.md). It creates the fixture outside the Typeglass repository.

```powershell
$ErrorActionPreference = 'Stop'
$toolchains = Join-Path $env:LOCALAPPDATA 'Typeglass\toolchains'
$env:GNOROOT = Join-Path $toolchains 'gno-v1.8.1-rc.1'
$gno = Join-Path $toolchains 'gno-v1.8.1-rc.1-bin\gno.exe'
& $gno version
if ($LASTEXITCODE -ne 0) { throw 'Gno version check failed' }

$fixture = Join-Path ([IO.Path]::GetTempPath()) ("typeglass-g09-$([guid]::NewGuid())")
[void][IO.Directory]::CreateDirectory($fixture)
$fixture
@'
module = "gno.land/r/dev/payablechecks"
gno = "0.9"
'@ | Set-Content -LiteralPath (Join-Path $fixture 'gnomod.toml') -Encoding utf8
@'
package payablechecks

import (
	"chain/runtime"
	"chain/runtime/unsafe"
)

var lastCaller address
var credited int64

func Deposit(cur realm) {
	if !cur.IsCurrent() {
		panic("invalid current realm")
	}
	previous := cur.Previous()
	if !previous.IsUserCall() {
		panic("direct user call required")
	}
	amount := unsafe.OriginSend().AmountOf("ugnot")
	if amount != 1000 {
		panic("expected exactly 1000ugnot")
	}
	runtime.AssertOriginCall()
	lastCaller = previous.Address()
	credited += amount
}
'@ | Set-Content -LiteralPath (Join-Path $fixture 'payablechecks.gno') -Encoding utf8
@'
package payablechecks

import (
	"chain"
	"testing"
)

var localUser = chain.PackageAddress("gno.land/r/dev/localtestuser")
var otherUser = chain.PackageAddress("gno.land/r/dev/othertestuser")

func TestDirectUserUsesRuntimeIdentity(cur realm, t *testing.T) {
	before := credited
	testing.SetRealm(testing.NewUserRealm(localUser))
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000}})
	Deposit(cross(cur))
	if lastCaller != localUser || credited != before+1000 {
		t.Fatalf("unexpected state: caller=%v credited=%d", lastCaller, credited)
	}

	testing.SetRealm(testing.NewUserRealm(otherUser))
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000}})
	Deposit(cross(cur))
	if lastCaller != otherUser || credited != before+2000 {
		t.Fatalf("runtime caller did not follow the second user: caller=%v credited=%d", lastCaller, credited)
	}
}

func TestRejectCodeRealmWithValidFunds(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(localUser))
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000}})
	Deposit(cross(cur))

	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/intermediary"))
	assertRejectedUnchanged(t, "direct user call required", func() {
		Deposit(cross(cur))
	})
}

func TestRejectInvalidFundsWithoutStateChange(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(localUser))
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000}})
	Deposit(cross(cur))

	testing.SetRealm(testing.NewUserRealm(otherUser))
	for _, send := range []chain.Coins{
		nil,
		{{Denom: "ugnot", Amount: 999}},
		{{Denom: "ugnot", Amount: 1001}},
		{{Denom: "uother", Amount: 1000}},
	} {
		testing.SetOriginSend(send)
		assertRejectedUnchanged(t, "expected exactly 1000ugnot", func() {
			Deposit(cross(cur))
		})
	}
}

func assertRejectedUnchanged(t *testing.T, want string, call func()) {
	t.Helper()
	beforeCaller, beforeCredit := lastCaller, credited
	var didPanic any
	didAbort := revive(func() {
		defer func() { didPanic = recover() }()
		call()
	})
	if didAbort != want && didPanic != want {
		t.Fatalf("expected %q, got abort %v and panic %v", want, didAbort, didPanic)
	}
	if lastCaller != beforeCaller || credited != beforeCredit {
		t.Fatalf("rejected call changed state: caller=%v credited=%d", lastCaller, credited)
	}
}
'@ | Set-Content -LiteralPath (Join-Path $fixture 'payablechecks_test.gno') -Encoding utf8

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
    throw 'Local payable checks failed'
  }
} finally {
  Pop-Location
}
```
