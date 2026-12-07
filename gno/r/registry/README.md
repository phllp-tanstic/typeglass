# Typeglass manifest registry

Proposed Onyx realm path
`gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/registry/v0`.

## Publish and update

`Publish` creates a manifest and `Update` replaces one. Both take the same five
string arguments after the VM-supplied `cur realm` parameter.

| Argument | Format |
| --- | --- |
| `realmPath` | Exact `gno.land/r/<g1-address>/<realm>` path, at most 240 bytes. Nested realm paths and version suffixes are accepted. |
| `description` | Nonblank UTF-8, up to 512 bytes. Tabs and newlines are allowed. Other control characters are rejected. |
| `units` | Comma-separated `target=unit` hints, such as `GetTab.Amount=ugnot`. Units start with an ASCII letter and may contain letters, digits, `%`, `/`, `_`, and `-`. A standalone `%` is also valid. Each unit uses at most 32 bytes. |
| `riskFlags` | Comma-separated flags from `payable`, `mutates-state`, `admin-only`, `experimental`, and `deprecated`. |
| `suggestedWidgets` | Comma-separated `target=widget` hints. Widgets are `text`, `textarea`, `number`, `checkbox`, `address`, or `amount`. |

Supply an empty string for an empty list. Each list allows up to 16 entries and
2,048 input bytes. Hint targets use dot-separated ASCII identifiers of at most
96 bytes in total. Duplicate flags and duplicate targets within the same list
are rejected. The complete serialized manifest is capped at 4,096 bytes.

Both writes require the current realm frame and a direct user as the previous
frame. The registry takes the publisher from that frame and compares its
canonical address with the full namespace segment. Publishing an existing
record and updating a missing one are rejected. Validation finishes before the
registry writes the record.

## Read a manifest

Call `Lookup(realmPath)` or pass `api/manifest/<address>/<realm>` to `Render`.
Append any nested or versioned segments as part of the realm suffix. Render's
API route accepts no query options. For RPC, use `abci_query` with `params.path`
set to `vm/qeval_json` and `params.data` set to the UTF-8 Base64 encoding of a
fully qualified expression such as:

```go
gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/registry/v0.Lookup("gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/catalog/v0")
```

Decode `result.response.ResponseBase.Data` from Base64 after checking the RPC
and ABCI errors. Require one typed result with `T["@type"]` equal to
`"/gno.PrimitiveType"`, `T.value` equal to `"16"`, and `V["@type"]` equal
to `"/gno.StringValue"`. Parse `results[0].V.value` as JSON. A found entry
has this shape.

```json
{
  "v": 1,
  "data": {
    "realm": "gno.land/r/g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6/catalog/v0",
    "publisher": "g1tr3r5x6xtq0k664z654z75f5ylwz94pluy3jn6",
    "description": "Example catalog",
    "units": [{ "target": "GetTab.Amount", "unit": "ugnot" }],
    "riskFlags": ["experimental"],
    "suggestedWidgets": [{ "target": "GetTab.tabID", "widget": "number" }]
  },
  "next": null
}
```

A valid path without a record returns `{"v":1,"data":null,"next":null}`.
Malformed paths raise an error. The envelope uses the live `apijson/v0`
package and keeps wire version `1`.

## Verify package status before applying metadata

The registry verifies namespace ownership. `chain.PackageAddress` derives
an address from a path and provides no package-existence evidence. Before
applying metadata, the consumer queries `vm/qpkgmeta_json` on the same network
as the registry and target realm. It requires the returned `path` to equal
the requested canonical path and `status` to equal `"live"`.
[Namespace ownership evidence](../../../docs/verification/gno-namespace-ownership.md)

## Windows verification

Run from the repository root with the pinned Windows installation. The
temporary workspace uses the checkout's `apijson/v0` sources and the tagged
AVL package. [Windows Gno toolchain](../../../docs/verification/windows-gno-toolchain.md)

```powershell
$ErrorActionPreference = 'Stop'
$toolchains = Join-Path $env:LOCALAPPDATA 'Typeglass\toolchains'
$env:GNOROOT = Join-Path $toolchains 'gno-v1.8.1-rc.1'
$gno = Join-Path $toolchains 'gno-v1.8.1-rc.1-bin\gno.exe'
& $gno version
if ($LASTEXITCODE) { throw 'Gno version check failed' }
$revision = git -C $env:GNOROOT rev-parse HEAD
if ($LASTEXITCODE -or $revision -cne '296f29ac3a70e2110bdc84c0975aa43625b31132') {
  throw 'Unexpected Gno source revision'
}

$registry = (Resolve-Path -LiteralPath 'gno/r/registry').Path
$apijson = (Resolve-Path -LiteralPath 'gno/p/apijson').Path
Push-Location -LiteralPath $registry
try {
  & $gno fmt -imports=false -w .
  if ($LASTEXITCODE) { throw 'Gno format failed' }
  & $gno fmt -imports=false -diff .
  if ($LASTEXITCODE) { throw 'Gno format check failed' }
} finally { Pop-Location }

$work = Join-Path $env:TEMP ('typeglass-registry-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $work | Out-Null
New-Item -ItemType File -Path (Join-Path $work 'gnowork.toml') | Out-Null
Copy-Item -LiteralPath $registry -Destination (Join-Path $work 'registry') -Recurse
Copy-Item -LiteralPath $apijson -Destination (Join-Path $work 'apijson') -Recurse
$avl = Join-Path $env:GNOROOT 'examples/gno.land/p/nt/avl/v0'
Copy-Item -LiteralPath $avl -Destination (Join-Path $work 'avl') -Recurse
$env:GNOHOME = Join-Path $work 'gno-home'

Push-Location -LiteralPath (Join-Path $work 'registry')
try {
  & $gno lint .
  if ($LASTEXITCODE) { throw 'Gno lint failed' }
  & $gno test -v .
  if ($LASTEXITCODE) { throw 'Gno tests failed' }
} finally { Pop-Location }
```

The local replay passed format, format check, lint, and all five tests. The
tests cover owner writes, a second account and intermediary rejection,
unchanged state after rejection, malformed paths, invalid and oversized
metadata, JSON escaping, and missing reads.
