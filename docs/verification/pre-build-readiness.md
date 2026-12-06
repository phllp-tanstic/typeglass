# Pre-build readiness — G0-16 through G0-18

Assessment completed **December 7, 2026 (Africa/Lagos)**. Gate criteria and scope come from the *Production Blueprint* tab in the local export *Typeglass Concept Document (Gnome Tavern Hackathon).pdf*, §§0, 8–12 (PDF pp. 11, 20–26). The export is outside this checkout.

| Gate | Outcome |
| --- | --- |
| G0-16 · Environment | **PARTIAL.** Windows tools, clean-clone Gno test and lint, and the clean TypeScript workflow replay passed. A green GitHub-hosted CI run is pending an authorized push. |
| G0-17 · Release destinations | **OPEN.** Public GitHub is verified, MIT is in the local tree, and Vercel is selected for Interact. npm account and scope access and Vercel repository access are unverified. |
| G0-18 · Schedule | **OWNER CONFIRMED.** The owner confirmed availability and is managing the schedule. The backward plan and blueprint cut order remain the planning record. |

**G0 stays open.** The blueprint requires all critical checks to pass and every gate item to have a recorded pass or fallback, with no unresolved failures. This check establishes the current environment and release gaps. It records no new fallback.

## G0-16 — Windows environment

### Initial inventory

| Check | Observation |
| --- | --- |
| Node, pnpm, npm, Git | Node `v24.16.0`, pnpm `12.5.1`, and npm `11.13.0` resolved under `C:\nvm4w\nodejs`. Node 24 is a supported LTS line. Git reports `2.34.0.windows.1`. [Node release status](https://nodejs.org/en/about/previous-releases) |
| Go and Gno | User-local Go `1.25.14 windows/amd64`. `gno version` and `gnokey version` report `v1.8.1-rc.1`. `gnodev --help` exited 0. Go build metadata on all three Gno binaries shows `296f29ac3a70e2110bdc84c0975aa43625b31132`. Go and Gno required explicit paths in this shell. [Windows installation and pin](windows-gno-toolchain.md) |
| Playwright | Existing `playwright-core` `1.65.2` under `%LOCALAPPDATA%\Typeglass\adena-g0-7` launched installed Microsoft Edge `158.0.4370.61` headlessly and read the expected page title. Exit 0. This tests the external Adena spike's browser setup. The product checkout has no Playwright dependency, config, or suite. |
| Fresh checkout | A temporary local clone of `0101eee` started clean. `gno test -v .` passed `TestPrecisionSample` and `gno lint .` produced no diagnostics. Both exited 0. `pnpm.cmd install --frozen-lockfile` exited 1 with `ERR_PNPM_NO_LOCKFILE` and generated an untracked manifest in the temporary clone. That baseline commit had no JavaScript manifest, workspace, lockfile, or product build scripts. |
| CI | At the initial check there was no workflow YAML. The public GitHub Actions workflows and runs APIs each returned HTTP 200 with `total_count: 0`. [Workflows](https://api.github.com/repos/phllp-tanstic/typeglass/actions/workflows) · [Runs](https://api.github.com/repos/phllp-tanstic/typeglass/actions/runs) |

PowerShell replay from the repository root:

```powershell
node --version
pnpm.cmd --version
npm.cmd --version
git --version
$root = Join-Path $env:LOCALAPPDATA 'Typeglass\toolchains'
$go = Join-Path $root 'go1.25.14\go\bin\go.exe'
$bin = Join-Path $root 'gno-v1.8.1-rc.1-bin'
& $go version
& "$bin\gno.exe" version
& "$bin\gnokey.exe" version
& "$bin\gnodev.exe" --help
"gnodevHelpExit=$LASTEXITCODE"
& $go version -m "$bin\gno.exe" "$bin\gnokey.exe" "$bin\gnodev.exe" |
  Select-String 'vcs.revision=|\.exe:'

$clone = Join-Path $env:TEMP ('typeglass-readiness-' + [guid]::NewGuid())
git clone --local --no-hardlinks --quiet (Get-Location).Path $clone
if ($LASTEXITCODE) { throw 'Local clone failed' }
git -C $clone checkout --detach --quiet 0101eee
if ($LASTEXITCODE) { throw 'Baseline checkout failed' }
git -C $clone status --short --branch
$env:GNOROOT = Join-Path $root 'gno-v1.8.1-rc.1'
Set-Location -LiteralPath "$clone\gno\verification"
& "$bin\gno.exe" test -v .
"testExit=$LASTEXITCODE"
& "$bin\gno.exe" lint .
"lintExit=$LASTEXITCODE"
Set-Location -LiteralPath $clone
pnpm.cmd install --frozen-lockfile
"pnpmInstallExit=$LASTEXITCODE"
```

The browser smoke used Node with `require("playwright-core")` from the spike directory, launched `chromium.launch({ channel: "msedge", headless: true })`, navigated to `data:text/html,<title>Typeglass browser smoke</title>`, and asserted the title before closing the browser.

### Pinned workspace replay

On December 7, 2026, a fresh Windows PowerShell clone of setup commit `2df4c3437b30d71c6cfa566393ac84f82f6b337b` passed the workflow commands on Node `24.16.0` and pnpm `12.5.1`. The workspace pins TypeScript `5.9.3`, ESLint `10.16.0`, typescript-eslint `8.74.0`, Prettier `3.8.1`, and Vitest `4.1.0`. The private core package and its test exercise setup only.

| Command | Exit | Evidence |
| --- | --- | --- |
| `npm.cmd install --global --prefix $prefix $packageManager` | 0 | Installed the pinned pnpm into the temporary prefix and resolved its shim from that path. |
| `pnpm.cmd install --frozen-lockfile` | 0 | Used the committed lockfile and reused the machine's pnpm store. The clone started without `node_modules`. |
| `pnpm.cmd lint` | 0 | ESLint and Prettier passed. |
| `pnpm.cmd typecheck` | 0 | Strict TypeScript passed for the package and test. |
| `pnpm.cmd test` | 0 | One test file and one test passed. |
| `pnpm.cmd build` | 0 | Emitted JavaScript and declarations. A separate Node import printed `ready` and exited 0. Git status stayed clean. |

Replay from the repository root with the pinned Node already selected:

```powershell
$scratch = Join-Path $env:TEMP ('typeglass-g0-16-' + [guid]::NewGuid())
$clone = Join-Path $scratch 'checkout'
git clone --local --no-hardlinks --quiet (Get-Location).Path $clone
if ($LASTEXITCODE) { throw 'Local clone failed' }
git -C $clone checkout --detach --quiet 2df4c3437b30d71c6cfa566393ac84f82f6b337b
if ($LASTEXITCODE) { throw 'Checkout failed' }
Set-Location -LiteralPath $clone
git rev-parse HEAD
if (git status --porcelain) { throw 'Fresh checkout is dirty' }
if ((node --version) -cne ('v' + (Get-Content .node-version))) { throw 'Unexpected Node version' }
$packageManager = node -p "require('./package.json').packageManager"
if ($LASTEXITCODE) { throw 'Cannot read the pnpm pin' }
$prefix = Join-Path $scratch 'typeglass-pnpm'
npm.cmd install --global --prefix $prefix $packageManager
if ($LASTEXITCODE) { throw 'pnpm provisioning failed' }
$env:PATH = "$prefix;$env:PATH"
if ((pnpm.cmd --version) -cne '12.5.1') { throw 'Unexpected pnpm version' }
pnpm.cmd install --frozen-lockfile
if ($LASTEXITCODE) { throw 'Frozen install failed' }
foreach ($task in 'lint','typecheck','test','build') {
  pnpm.cmd $task
  "${task}Exit=$LASTEXITCODE"
  if ($LASTEXITCODE) { throw "$task failed" }
}
node --input-type=module -e "import { workspaceSmoke } from './packages/core/dist/index.js'; if (workspaceSmoke !== 'ready') process.exit(1); console.log(workspaceSmoke);"
if ($LASTEXITCODE) { throw 'Build import failed' }
if (!(Test-Path -LiteralPath 'packages/core/dist/index.d.ts')) { throw 'Missing built declarations' }
if (git status --porcelain) { throw 'Checkout changed during verification' }
```

The [TypeScript workflow](../../.github/workflows/typescript.yml) is committed locally and is configured for push and pull request events on a GitHub-hosted Windows runner. Hosted execution is pending an authorized push. The existing Playwright smoke remains separate from the product checkout. Repository browser tests await Interact.

## G0-17 — Release destinations

| Destination | Evidence and owner action |
| --- | --- |
| GitHub | Public `phllp-tanstic/typeglass` matches the local remote. The public API reports `private: false` and public `main` at `dc090acb15f1a6c755afa9d4aa2609773ed735e7`. Release commits require a later authorized push and a public checkout check. [Repository](https://github.com/phllp-tanstic/typeglass) · [Public API](https://api.github.com/repos/phllp-tanstic/typeglass) |
| npm | On December 7, `npm.cmd whoami --registry https://registry.npmjs.org/` exited 1 with `ENEEDAUTH`. An authenticated username, control of `@phllp-tanstic`, and access to a personal fallback scope could not be established. The earlier 404 results for `typeglass`, `@phllp-tanstic/typeglass`, and `@typeglass/react` describe package records. The owner needs to sign in. If the authenticated account lacks access to `@phllp-tanstic`, verify the account's matching personal scope and check the candidate package name before recommending it. [CLI registry lookup](https://registry.npmjs.org/typeglass) · [Scoped lookup](https://registry.npmjs.org/@phllp-tanstic%2ftypeglass) · [React registry lookup](https://registry.npmjs.org/@typeglass%2freact) · [npm scope rules](https://docs.npmjs.com/about-scopes/) |
| Interact hosting | The owner selected **Vercel** for Interact. On December 7, Vercel CLI `56.5.0` returned an invalid-token error from `vercel.cmd whoami` and exited 1. The team-list command prompted for sign-in and was stopped. Browser access to a possible signed-in session was unavailable. The intended Vercel team and the visibility of `phllp-tanstic/typeglass` in its repository picker remain unverified. The owner needs to sign in to the intended Vercel account and check the picker. If prompted, the GitHub repository owner will need to approve the Vercel GitHub App's access to that repository. [Vercel GitHub import permissions](https://vercel.com/docs/git/vercel-for-github) |
| License | **MIT** is selected and the standard text is in the [root LICENSE](../../LICENSE), with owner-approved attribution `Copyright (c) 2026 phllp-tanstic`. GitHub license detection awaits an authorized push. [MIT text](https://spdx.org/licenses/MIT.html) |

Typeglass remains the approved name. The exact-name software collision, incomplete trademark coverage, and unverified npm scope remain in the naming record. [Naming decision](hackathon-and-name-checks.md)

## G0-18 — Backward plan to submission

The blueprint sets the internal target at **December 17, 12:00 UTC (13:00 WAT)**. The official deadline is **December 18, 01:00 UTC (02:00 WAT)**, 13 hours later. The checkpoints below use blueprint §9 and the current December 7 starting position. G0 was originally due December 5. [Official event deadline](https://dorahacks.io/hackathon/gnome-tavern/detail)

| Latest checkpoint | Required outcome |
| --- | --- |
| Dec 17 by 13:00 WAT | Owner submits through DoraHacks and verifies confirmation. Have the live Onyx links, public repo and README, demo video, and short description ready. |
| Dec 16 | Freeze the release and record the real product. Check public Interact and Onyx links, clean npm install and quickstart, CI, security checks, and the submission package. Reserve the remaining time for submission fixes. |
| Dec 14 | Public Interact works with three real realms, including a mainnet read. Exercise the generated flow with Adena approval and confirmed Onyx results. |
| Dec 11–12 | Finish the React/Adena flow and CLI. Verify typed reads, live payable calls, and the fresh-install quickstart. |
| Dec 8–9 | Generate strict-compiling types, including the Tavern Tab `GetTab` comparison. In parallel, test and deploy the versioned Onyx chain kit and showcases early enough for activation. Verify the registry is live and usable by the generated workflow. |
| Dec 7 | Resolve G0 gaps or log authorized fallbacks, establish the workspace and CI, verify release destinations, and check the authenticated form. |

The critical path is workspace and CI → live schema and code generation → React/Adena and CLI → hosted Interact → live acceptance → recording and submission. The Onyx chain kit and registry run in parallel and join before live acceptance. The owner confirmed availability and manages scheduling, including the manual release and submission windows.

**Blueprint §12 cut order, first to last.** Showcase polish → documentation-site extras → CLI template options → features in the second showcase realm. Keep live chain verification, tests, security checks, the quickstart, and the submission package. The blueprint keeps the second showcase itself in scope.

**Planning estimate: 4–6 active owner hours.** This estimate covers account and form checks, authorized Onyx and Adena approvals, release review and recording, and DoraHacks submission. The owner sets the calendar.

## Remaining decisions and evidence limits

- Run the TypeScript workflow on GitHub after an authorized push and record its result.
- Confirm the authenticated npm username and scope access. Check repository visibility in the intended Vercel team and obtain GitHub App approval if the picker requires it.
- Review the authenticated DoraHacks form. Exact fields, validation, and video limits remain unverified. [Public submission requirements](hackathon-and-name-checks.md)
- Carry forward the authorization evidence at its tested scope. G0-9 passed locally for caller and payable checks and preserved application state after rejection. Live rejection and bank-balance rollback remain unverified. G0-10 verified address-based ownership with a live read and registry publish/update with local tests. Live two-account registry enforcement remains pending. The existing live precision realm and Adena deposit establish their specific checks. [Caller and payable evidence](gno-caller-and-payable-checks.md) · [Namespace ownership](gno-namespace-ownership.md) · [Precision realm](first-realm-onyx.md) · [Adena receipt](onyx-adena-deposit.md)
