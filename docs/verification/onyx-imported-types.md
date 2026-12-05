# Onyx imported named type discovery

**PASS for an imported defined return type.** Starting with `gno.land/r/nt/grc20reg/v0` and `Get`, the metadata-only replay resolved `*grc20.Token` to the named schema owned by `gno.land/p/nt/grc20/v0`. No lookup key, function evaluation, object query, or wallet was used.

## Network and candidate

The official RPC `https://rpc.onyx.testnets.gno.land:443` reported `onyx-1` on 2026-12-05 UTC. The replay used PowerShell 7.6.10 on Windows. [Official Gno network documentation](https://docs.gno.land/resources/gnoland-networks/)

```json
{"observedUtc":"2026-12-05T21:07:50.1561214Z","http":200,"chainId":"onyx-1","height":"1651103","blockTimeUtc":"2026-12-05T21:07:46.160182582Z"}
```

I first inspected the exported declarations of the previously verified wugnot and Tavern Tab realms with `vm/qdoc`. Neither scan surfaced a directly package-qualified parameter or result. The already-known GRC20 registry dependency exposed a direct imported return on `Get`, so I restarted discovery with just that realm path and function name.

## Declaration, import, and schema

**`vm/qfuncs`**, observed at `2026-12-05T21:07:51.0636569Z`. This is the decoded entry. The result preserves the pointer and the full path of the named pointee.

```json
{"FuncName":"Get","Params":[{"Name":"key","Type":"string","Value":""}],"Results":[{"Name":".res.0","Type":"*gno.land/p/nt/grc20/v0.Token","Value":""}]}
```

**`vm/qdoc`**, observed at `2026-12-05T21:07:51.8787060Z`. The declaration uses the qualifier `grc20` and supplies the source filename. Its package-wide `imports` list contains `gno.land/p/nt/grc20/v0` as a string and gives no local qualifier for that entry. [Official signature, documentation, and source query formats](https://docs.gno.land/users/interact-with-gnokey/)

```json
{"type":"","name":"Get","crossing":false,"signature":"func Get(key string) *grc20.Token","doc":"","params":[{"name":"key","type":"string","doc":""}],"results":[{"name":"","type":"*grc20.Token","doc":""}],"file":"grc20reg.gno","line":"60"}
```

```json
["chain","gno.land/p/moul/md/v0","gno.land/p/nt/avl/rotree/v0","gno.land/p/nt/avl/v0","gno.land/p/nt/fqname/v0","gno.land/p/nt/grc20/v0","gno.land/p/nt/ufmt/v0","strings"]
```

**`vm/qfile`** on the returned file at `2026-12-05T21:07:52.8973231Z` confirmed the actual file-level import, `"gno.land/p/nt/grc20/v0"`, with no explicit local import alias. The owning package's own `vm/qdoc` at `2026-12-05T21:07:53.7441455Z` returned `package grc20 // import "gno.land/p/nt/grc20/v0"`. This binds `grc20` to the import path even though the path ends in `v0`. Its type entry reports `name: "Token"`, `kind: "struct"`, and `alias: false`.

The deployed `Get` returns a nil pointer for a missing key, as shown by `if token == nil { return nil }`. This supplies nullability at the declaration level. The sample tested only schema discovery.

**`vm/qtype_json`**, observed at `2026-12-05T21:07:54.6481109Z`. After separating the pointer marker from the named type, I sent `gno.land/p/nt/grc20/v0.Token`. The successful response echoed that ID and returned `/gno.DeclaredType` owned by the imported package. The underlying schema is `/gno.StructType`. The following is a projection of the reply, followed by two unmodified entries from `type.Base.Fields`. [Official TypeID format and primitive kinds](https://docs.gno.land/builders/query-state-api/)

```json
{"typeid":"gno.land/p/nt/grc20/v0.Token","kind":"/gno.DeclaredType","PkgPath":"gno.land/p/nt/grc20/v0","Name":"Token","base":"/gno.StructType","fieldNames":["id","name","symbol","decimals","ledger","origRealm"]}
```

```json
{"Name":"id","Type":{"@type":"/gno.PrimitiveType","value":"16"}}
{"Name":"decimals","Type":{"@type":"/gno.PrimitiveType","value":"32"}}
```

## Outcomes and TypeScript mapping

| Case | Outcome |
| --- | --- |
| Imported named return | PASS. The owning package and schema were resolved from live Onyx using the realm path and function name. |
| Ordinary import | Observed. The default qualifier came from the imported package's declared name. |
| Explicit import alias | Unverified. This import uses the package's default name. An import alias would bind a different local qualifier to the same package path without creating a type. |
| Type alias `type A = B` | Unverified. No such declaration was encountered in the selected example. It would give another name to an existing type. |
| Defined type | Observed as `type Token struct { … }`. This declaration creates a distinct type with its own ID. The separate `type A B` syntax for defining a type from an existing type was unverified. |

For a hydrated schema projection, the evidence supports the following proposed TypeScript shape. The string fields come from primitive kind `16`. I chose `bigint` to preserve Gno `int` values (kind `32`). The ledger is a pointer to `PrivateLedger` whose schema includes recursive references. This replay leaves the ledger representation as `unknown` rather than claiming that all recursive fields can be hydrated.

```typescript
interface Grc20Token {
  id: string
  name: string
  symbol: string
  decimals: bigint
  ledger: unknown
  origRealm: string
}

declare function Get(key: string): Promise<Grc20Token | null>
```

This is a proposed generated type for a client with a verified decoder. The visibility of fields in the schema and the source's nil branch establish the declaration shape. Runtime hydration and the wire encoding of nil remain open for this function.

## Reproduce in PowerShell on Windows

The following ran as written with the package-specific inputs `$realm` and `$functionName` below. The helper checks transport, JSON-RPC and ABCI success before decoding UTF-8 from base64. [Official JSON-RPC response format](https://docs.gno.land/resources/rpc-endpoints/)

```powershell
$ErrorActionPreference = 'Stop'
$rpc = 'https://rpc.onyx.testnets.gno.land:443'

$statusHttp = Invoke-WebRequest -Uri "$rpc/status" -TimeoutSec 20
$status = $statusHttp.Content | ConvertFrom-Json
if ($statusHttp.StatusCode -ne 200 -or $status.error -or $status.result.node_info.network -cne 'onyx-1') {
  throw $statusHttp.Content
}
[ordered]@{
  observedUtc = [DateTime]::UtcNow.ToString('o')
  http = [int]$statusHttp.StatusCode
  chainId = $status.result.node_info.network
  height = $status.result.sync_info.latest_block_height
  blockTimeUtc = $status.result.sync_info.latest_block_time
} | ConvertTo-Json -Compress

function Invoke-GnoDiscovery ([string]$path, [string]$data) {
  $request = @{
    jsonrpc = '2.0'
    id = 'typeglass-discovery'
    method = 'abci_query'
    params = @{
      path = $path
      data = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($data))
    }
  } | ConvertTo-Json -Depth 5 -Compress
  $http = Invoke-WebRequest -Uri "$rpc/" -Method Post -ContentType 'application/json' -Body $request -TimeoutSec 20 -SkipHttpErrorCheck
  if ($http.StatusCode -ne 200) { throw "HTTP $($http.StatusCode) $($http.Content)" }
  $body = $http.Content | ConvertFrom-Json
  $abci = $body.result.response.ResponseBase
  if ($body.error -or -not $abci -or $null -ne $abci.Error -or [string]::IsNullOrEmpty($abci.Data)) {
    throw "HTTP $($http.StatusCode) $($http.Content)"
  }
  [pscustomobject]@{
    observedUtc = [DateTime]::UtcNow.ToString('o')
    text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($abci.Data))
  }
}

$realm = 'gno.land/r/nt/grc20reg/v0'
$functionName = 'Get'
$signatureReply = Invoke-GnoDiscovery 'vm/qfuncs' $realm
$signatureReply.observedUtc
$signature = @($signatureReply.text | ConvertFrom-Json |
  Where-Object FuncName -CEQ $functionName)
if ($signature.Count -ne 1 -or @($signature[0].Results).Count -ne 1) {
  throw 'Expected one exported signature with one result'
}
$signature[0] | ConvertTo-Json -Depth 8 -Compress

$docReply = Invoke-GnoDiscovery 'vm/qdoc' $realm
$docReply.observedUtc
$doc = $docReply.text | ConvertFrom-Json
$decl = @($doc.funcs | Where-Object { $_.name -ceq $functionName -and $_.type -ceq '' })
if ($doc.package_path -cne $realm -or $decl.Count -ne 1 -or @($decl[0].results).Count -ne 1) {
  throw 'Expected one declaration in the requested realm'
}
$decl = $decl[0]
$decl | ConvertTo-Json -Depth 8 -Compress
ConvertTo-Json -InputObject $doc.imports -Compress

# This replay handles a pointer to an imported named result.
$selector = [regex]::Match($decl.results[0].type, '^\*(?<qualifier>\w+)\.(?<name>\w+)$')
$qualified = [regex]::Match($signature[0].Results[0].Type, '^\*(?<path>[^\s*]+)\.(?<name>\w+)$')
if (-not $selector.Success -or -not $qualified.Success -or
    $selector.Groups['name'].Value -cne $qualified.Groups['name'].Value) {
  throw 'Expected matching source and VM types for a single imported pointer result'
}
$qualifier = $selector.Groups['qualifier'].Value
$typeName = $selector.Groups['name'].Value
$owner = $qualified.Groups['path'].Value
if ($owner -ceq $realm -or $owner -cnotin $doc.imports) {
  throw 'Expected the VM type path to match an external package import'
}

$source = Invoke-GnoDiscovery 'vm/qfile' "$realm/$($decl.file)"
$source.observedUtc
$sourceLines = $source.text -split '\r?\n'
$importPattern = '^\s*(?:(?<local>[A-Za-z_][A-Za-z_0-9]*)\s+)?"' +
  [regex]::Escape($owner) + '"\s*$'
$matchesInFile = @($sourceLines | Select-String -CaseSensitive -Pattern $importPattern)
if ($matchesInFile.Count -ne 1) { throw 'Expected one matching import in the declaring file' }
$matchesInFile[0].Line.Trim()
$functionPattern = '^' + [regex]::Escape($decl.signature) + '\s*\{'
$sourceLines | Select-String -CaseSensitive -Pattern $functionPattern -Context 0,6

$ownerReply = Invoke-GnoDiscovery 'vm/qdoc' $owner
$ownerReply.observedUtc
$ownerDoc = $ownerReply.text | ConvertFrom-Json
$ownerDoc.package_line
$packageName = [regex]::Match($ownerDoc.package_line, '^package\s+(?<name>\w+)').Groups['name'].Value
$explicitQualifier = $matchesInFile[0].Matches[0].Groups['local'].Value
$localQualifier = if ($explicitQualifier) { $explicitQualifier } else { $packageName }
$ownerType = @($ownerDoc.types | Where-Object name -CEQ $typeName)
if ($ownerDoc.package_path -cne $owner -or $localQualifier -cne $qualifier -or
    $ownerType.Count -ne 1 -or $ownerType[0].alias -ne $false) {
  throw 'Expected matching import qualifier and a defined type in the owning package'
}
$ownerType[0] | Select-Object name,alias,kind,file | ConvertTo-Json -Compress

$typeId = "$owner.$typeName"
$typeReply = Invoke-GnoDiscovery 'vm/qtype_json' $typeId
$typeReply.observedUtc
$schema = $typeReply.text | ConvertFrom-Json
$type = $schema.type
if ($schema.typeid -cne $typeId -or $type.'@type' -cne '/gno.DeclaredType' -or
    $type.PkgPath -cne $owner -or $type.Name -cne $typeName -or
    $type.Base.'@type' -cne '/gno.StructType') {
  throw 'Unexpected type identity or schema'
}
[ordered]@{
  typeid = $schema.typeid
  kind = $type.'@type'
  PkgPath = $type.PkgPath
  Name = $type.Name
  base = $type.Base.'@type'
  fieldNames = @($type.Base.Fields.Name)
} | ConvertTo-Json -Depth 5 -Compress
$type.Base.Fields | Where-Object { $_.Type.'@type' -ceq '/gno.PrimitiveType' } |
  ForEach-Object { $_ | ConvertTo-Json -Depth 8 -Compress }
$PSVersionTable.PSVersion.ToString()
```

## Resolver rule

For the observed pointer-to-named-result form, pair the `qdoc` declaration with the matching `qfuncs` result. Keep the pointer wrapper and use the VM's fully qualified name as the owner candidate. Confirm the path against the import in the file that declares the function and confirm the default qualifier against the owning package's declared name. Query `qtype_json` with `<owner-path>.<type-name>` and verify its returned identity. Emit `unknown` with a warning for the affected type or field when the owner cannot be matched unambiguously, the returned identity disagrees, or the available schema cannot support a concrete mapping. In this example that fallback applies to the proposed ledger field until recursive decoding is verified.
