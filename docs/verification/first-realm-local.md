# Gate G0-3 first realm local verification

**Status: verified locally; Onyx deployment pending.** At `2026-12-05T23:10:23.1077306Z`, the native Windows Gno `v1.8.1-rc.1` toolchain reran formatting, testing, and linting [gno/verification](../../gno/verification) with the approved Onyx module path.

The stateless realm exposes one function, `func PrecisionSample() int64`. It returns exactly `9007199254740993` in decimal. This is `2^53 + 1`, an integer above JavaScript's safe-integer range that a JavaScript `number` would round. `TestPrecisionSample` compares the return value directly with a typed `int64` constant, using integer arithmetic throughout.

| Local command | Exit code | Result |
| --- | --- | --- |
| `gno fmt -w .` | 0 | Formatter completed |
| `gno test -v .` | 0 | `TestPrecisionSample` passed |
| `gno lint .` | 0 | No diagnostics |

## Reproduce in PowerShell

Run from the repository root with the native toolchain installed as recorded in the [Windows toolchain note](windows-gno-toolchain.md).

```powershell
$ErrorActionPreference = 'Stop'
$root = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Typeglass\toolchains'
$env:GNOROOT = Join-Path $root 'gno-v1.8.1-rc.1'
$gno = Join-Path $root 'gno-v1.8.1-rc.1-bin\gno.exe'

Push-Location -LiteralPath 'gno/verification'
try {
  & $gno version
  if ($LASTEXITCODE -ne 0) { throw 'Gno version check failed' }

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
    throw 'Local realm checks failed'
  }
} finally {
  Pop-Location
}
```

## Onyx check pending

The approved module path in `gno/verification/gnomod.toml` is `gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification`. Use that same path for the package-path argument once deployment is authorized.

After deployment, Gate G0-3 still needs to confirm the realm and `PrecisionSample() int64` signature on `onyx-1`, then query `gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/verification.PrecisionSample()` and check that it decodes to exactly `9007199254740993`. The live RPC wire encoding and on-chain precision check remain unverified. This run made no on-chain requests.
