# Windows Gno toolchain verification

## Release and live network

The official Onyx upgrade ledger identifies `v1.8.1-rc.1` as the latest documented Onyx release. The rollout record marks it complete on 2026-12-02. The release tag resolves to commit `296f29ac3a70e2110bdc84c0975aa43625b31132`. [Gno networks](https://docs.gno.land/resources/gnoland-networks/) · [Onyx upgrade ledger](https://github.com/gnolang/gno/blob/chain/mainnet/misc/deployments/onyx.gno.land/UPGRADES.md) · [Rollout record](https://github.com/gnolang/gno/issues/6567) · [Pinned release](https://github.com/gnolang/gno/releases/tag/v1.8.1-rc.1)

On 2026-12-05 at `22:28:29.7723212Z`, the public RPC reported chain ID `onyx-1` and `build_version: "v1.8.1-rc.1"` at height `1652410`. The distinct `node_info.version` field was `v1.0.0-rc.0`. Onyx Gnoweb reported the same build version and chain ID at height `1652411`. This confirms the build reported by those live endpoints. [RPC status](https://rpc.onyx.testnets.gno.land/status) · [Gnoweb status](https://onyx.testnets.gno.land/status.json) · [Status handler in the pinned release](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/gno.land/pkg/gnoweb/status.go)

```powershell
$ErrorActionPreference = 'Stop'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'
$status = (Invoke-RestMethod -Uri "$rpc/status" -TimeoutSec 20).result
if ($status.node_info.network -cne 'onyx-1') { throw 'Unexpected chain ID' }
[ordered]@{
  observedUtc = [DateTime]::UtcNow.ToString('o')
  chainId = $status.node_info.network
  nodeInfoVersion = $status.node_info.version
  buildVersion = $status.build_version
  height = $status.sync_info.latest_block_height
  blockTimeUtc = $status.sync_info.latest_block_time
} | ConvertTo-Json -Compress
(Invoke-RestMethod -Uri 'https://onyx.testnets.gno.land/status.json' -TimeoutSec 20).gnoland | ConvertTo-Json -Compress
```

The tagged root and gnodev modules both declare Go `1.25.9`. I chose the official Windows amd64 Go `1.25.14` ZIP and verified its SHA-256 before extraction. This release publishes `gno`, `gnokey`, `gnodev`, `gnoland`, and `gnoweb` artifacts for Linux and macOS. Its build workflow supplies the command source paths and release-version linker flag used below. [Root go.mod](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/go.mod) · [gnodev go.mod](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/contribs/gnodev/go.mod) · [Release build workflow](https://github.com/gnolang/gno/blob/v1.8.1-rc.1/.github/workflows/release-chain-tag.yml) · [Official Go archives and checksums](https://go.dev/dl/#go1.25.14)

## Windows inventory

Initial check in PowerShell `7.6.10` on Windows x64 build `10.0.26300`.

| Command | Initial discovery |
| --- | --- |
| `go` | Missing from command resolution |
| `git` | `C:\Program Files\Git\cmd\git.exe` · `2.34.0.windows.1` |
| `gno` | Missing from command resolution |
| `gnokey` | Missing from command resolution |
| `gnodev` | Missing from command resolution |

```powershell
$PSVersionTable.PSVersion.ToString()
[Runtime.InteropServices.RuntimeInformation]::OSDescription
[Runtime.InteropServices.RuntimeInformation]::OSArchitecture
foreach ($name in 'go','git','gno','gnokey','gnodev') {
  $tool = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $tool) { "$name MISSING"; continue }
  "$name $($tool.Source)"
  if ($name -in 'go','gno','gnokey','gnodev') { & $tool.Source version 2>&1 } else { & $tool.Source --version 2>&1 }
}
```

## User-local installation

Install root: `$env:LOCALAPPDATA\Typeglass\toolchains`. Use the executable paths directly from PowerShell. The installation used process-local settings and required no administrator privileges, system PATH change, or WSL.

| Command | Executable relative to the install root | Verified version or result |
| --- | --- | --- |
| `go` | `go1.25.14\go\bin\go.exe` | `go version go1.25.14 windows/amd64` |
| `gno` | `gno-v1.8.1-rc.1-bin\gno.exe` | `gno version: v1.8.1-rc.1` |
| `gnokey` | `gno-v1.8.1-rc.1-bin\gnokey.exe` | `gnokey version: v1.8.1-rc.1` |
| `gnodev` | `gno-v1.8.1-rc.1-bin\gnodev.exe` | `--help` exited `0`. This release has no version subcommand. Go build metadata identifies the pinned revision. |

Go build metadata confirmed `GOOS=windows`, `GOARCH=amd64`, `vcs.revision=296f29ac3a70e2110bdc84c0975aa43625b31132`, and `vcs.modified=false` on all three Gno executables. The tagged source checkout supplies the standard library through the process-local `GNOROOT`. An initial build attempted before the clone completed reported `cannot find main module`. After checkout finished, all three builds exited `0`.

For a fresh setup, run these PowerShell blocks in order:

```powershell
$ErrorActionPreference = 'Stop'
$root = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Typeglass\toolchains'
$goRoot = Join-Path $root 'go1.25.14'
[void][IO.Directory]::CreateDirectory($goRoot)
$archive = Join-Path ([IO.Path]::GetTempPath()) ('typeglass-go1.25.14-' + [guid]::NewGuid() + '.zip')
Invoke-WebRequest -Uri 'https://go.dev/dl/go1.25.14.windows-amd64.zip' -OutFile $archive -TimeoutSec 180 -ProgressAction SilentlyContinue
$expected = '119044a92b3987c341cd6aebb256676dd4780d292f7b4e72a3e9976677841697'
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ine $expected) { throw 'Go ZIP checksum mismatch' }
Expand-Archive -LiteralPath $archive -DestinationPath $goRoot
Remove-Item -LiteralPath $archive
& "$goRoot\go\bin\go.exe" version
if ($LASTEXITCODE -ne 0) { throw 'Go version check failed' }
```

```powershell
$ErrorActionPreference = 'Stop'
$root = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Typeglass\toolchains'
[void][IO.Directory]::CreateDirectory($root)
$source = Join-Path $root 'gno-v1.8.1-rc.1'
git -c core.longpaths=true clone --depth 1 --branch v1.8.1-rc.1 --config core.longpaths=true https://github.com/gnolang/gno.git $source
if ($LASTEXITCODE -ne 0) { throw 'Gno clone failed' }
$commit = git -C $source rev-parse HEAD
if ($commit -cne '296f29ac3a70e2110bdc84c0975aa43625b31132') { throw "Unexpected source commit $commit" }
$source
$commit
Get-ChildItem -LiteralPath $source -Name | Where-Object { $_ -match '^(go\.|gnovm$)' }
```

```powershell
$ErrorActionPreference = 'Stop'
$root = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Typeglass\toolchains'
$source = Join-Path $root 'gno-v1.8.1-rc.1'
$goExe = Join-Path $root 'go1.25.14\go\bin\go.exe'
$bin = Join-Path $root 'gno-v1.8.1-rc.1-bin'
[void][IO.Directory]::CreateDirectory($bin)
$env:GOTOOLCHAIN = 'local'
$env:CGO_ENABLED = '0'
$env:GOCACHE = Join-Path $root 'go-build-cache'
$env:GOMODCACHE = Join-Path $root 'go-module-cache'
$env:GNOROOT = $source
$ldflags = '-w -s -X github.com/gnolang/gno/tm2/pkg/version.Version=v1.8.1-rc.1'

Set-Location -LiteralPath $source
& $goExe version
& $goExe build -mod=readonly -ldflags $ldflags -o "$bin\gno.exe" ./gnovm/cmd/gno
"gnoBuildExit=$LASTEXITCODE"
if ($LASTEXITCODE -ne 0) { throw 'gno build failed' }
& $goExe build -mod=readonly -ldflags $ldflags -o "$bin\gnokey.exe" ./gno.land/cmd/gnokey
"gnokeyBuildExit=$LASTEXITCODE"
if ($LASTEXITCODE -ne 0) { throw 'gnokey build failed' }
& "$bin\gno.exe" version
& "$bin\gnokey.exe" version

Set-Location -LiteralPath "$source\contribs\gnodev"
& $goExe build -mod=readonly -ldflags $ldflags -o "$bin\gnodev.exe" .
$devBuildExit = $LASTEXITCODE
"gnodevBuildExit=$devBuildExit"
if ($devBuildExit -eq 0) {
  & "$bin\gnodev.exe" --help
  "gnodevHelpExit=$LASTEXITCODE"
}

& $goExe version -m "$bin\gno.exe" "$bin\gnokey.exe" "$bin\gnodev.exe" |
  Select-String -Pattern '\.exe:','^\s+path\s','GOARCH=','GOOS=','vcs.revision=','vcs.modified='
```

## Local smoke test

The replay created a three-file package outside the repository at `%TEMP%\typeglass-gno-smoke-0b9bc5c5-352b-4226-990f-f2f29606c664`. No local node was started.

| Check | Exit | Outcome |
| --- | --- | --- |
| `gno test -v .` | `0` | PASS. `TestAnswer` ran and passed. |
| `gno lint .` | `0` | PASS. No diagnostics. |
| `gnodev --help` | `0` | PASS. Listed the `local` and `staging` subcommands. |
| `gnokey maketx addpkg --help` | `1` | Command present. Help printed `addpkg [flags] <key-name>` and the `-pkgdir`, `-pkgpath`, `-chainid`, and `-remote` flags. |

With `$bin` and `$env:GNOROOT` set by the build block, run this smoke check:

```powershell
$smoke = Join-Path ([IO.Path]::GetTempPath()) ('typeglass-gno-smoke-' + [guid]::NewGuid())
[void][IO.Directory]::CreateDirectory($smoke)
$smoke
@'
module = "gno.land/p/typeglass/smoke"
gno = "0.9"
'@ | Set-Content -LiteralPath "$smoke\gnomod.toml" -Encoding utf8
@'
package smoke

func Answer() int {
	return 42
}
'@ | Set-Content -LiteralPath "$smoke\smoke.gno" -Encoding utf8
@'
package smoke

import "testing"

func TestAnswer(t *testing.T) {
	if got := Answer(); got != 42 {
		t.Fatalf("Answer() = %d, want 42", got)
	}
}
'@ | Set-Content -LiteralPath "$smoke\smoke_test.gno" -Encoding utf8
Set-Location -LiteralPath $smoke
& "$bin\gno.exe" test -v .
$testExit = $LASTEXITCODE
"testExit=$testExit"
& "$bin\gno.exe" lint .
$lintExit = $LASTEXITCODE
"lintExit=$lintExit"
& "$bin\gnokey.exe" maketx addpkg --help
$helpExit = $LASTEXITCODE
"addpkgHelpExit=$helpExit"
if ($testExit -ne 0 -or $lintExit -ne 0) { throw 'Local smoke did not pass' }
```

## Deployment readiness

The native Windows toolchain is ready for an authorized wallet setup step. There is no local toolchain blocker for the tested commands. The smallest next step toward deploying Typeglass is to prepare the actual realm under the intended Onyx namespace and run the same local test and lint against it. Wallet setup, funding, signing, broadcast, and actual Onyx `addpkg` acceptance are pending. The help check establishes command availability.
