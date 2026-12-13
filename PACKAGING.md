# Beacon Packaging

> **Reviewed and patched** — see "Changes from initial implementation" at the bottom for what changed and why. Short version: no committed lockfile meant non-reproducible installs, a version-check gap could silently reuse a stale portable Node, a failed `bootstrap.ps1` produced a "successful" install with a silently broken app, and the installer never checked whether bootstrap actually succeeded. All four are fixed below.

## Human Version

### What this is

Beacon's packaging pipeline produces a lightweight Windows installer (~2.6 MB) that downloads Node.js and npm dependencies at install time instead of bundling them. This avoids shipping ~80 MB of Node.js runtime and node_modules in the installer.

### How it works

The build produces a **slim package** containing only:
- Beacon desktop app (Neutralino .exe + frontend resources)
- Compiled backend JS code
- Database migrations
- A bootstrap script

When a user runs the installer, the bootstrap script:
1. **Downloads portable Node.js** (from nodejs.org) to `runtime/node/`, pinned to an exact version — skips re-downloading only if what's already there matches that exact version, so a version bump can't silently leave a stale runtime behind
2. **Runs `npm ci --omit=dev`** against a committed `package-lock.json` to restore backend dependencies to `runtime/server/node_modules/` — reproducible by construction, not just "whatever's on npm today"
3. **cloudflared is already handled** — it downloads itself on first launch

The best part: native modules like `better-sqlite3` are compiled for the exact Node.js version downloaded, so ABI mismatches **cannot happen**.

If bootstrap fails (no internet, antivirus quarantines the Node download, `better-sqlite3` needs a C++ compiler that isn't installed), the installer now shows a clear dialog explaining what happened and how to retry — it used to install "successfully" and silently leave a broken app behind. If a user somehow ends up with the app installed but bootstrap never completed, **the app itself also detects this on launch** and shows an in-app banner rather than doing nothing.

### Requirements to build the installer

| Tool | Where to get it |
|---|---|
| Node.js >= 20 | nodejs.org |
| Neutralino CLI (`neu`) | `npm install -g @neutralinojs/neu` |
| Inno Setup 6+ | jrsoftware.org/isinfo.php (for the .exe installer) |
| PowerShell 5.1+ | Built into Windows |

### Commands

```powershell
# ONE COMMAND — builds everything, produces the installer
.\installer\windows\build-installer.ps1

# Or via npm:
npm run build:installer

# Build just the slim package (for ZIP distribution, no Inno Setup needed)
.\installer\windows\build-slim.ps1
```

**Output:**
- `dist/Beacon-Setup-1.0.0.exe` — The lightweight Windows installer (~2.6 MB)
- `dist/beacon-slim/` — The slim package folder (for ZIP distribution)

### How end users install

1. Run `Beacon-Setup-1.0.0.exe`
2. Installer copies files to a per-user location (no admin rights needed — see "PrivilegesRequired=lowest and {autopf}" under Key Design Decisions below)
3. Installer runs the bootstrap script (PowerShell window appears) and waits for it to actually finish
4. Bootstrap downloads Node.js (~50 MB) + runs `npm ci` against the committed lockfile
5. If bootstrap failed, a dialog explains why before install finishes — Beacon still launches either way, and will show its own error banner if the runtime truly isn't there
6. Beacon launches

Or for ZIP distribution: unzip `beacon-slim/` anywhere, run `bootstrap.ps1` once, then launch `beacon-win_x64.exe`.

---

## AI Version

### Architecture Overview

Beacon's build pipeline is split into two independent paths:

**Path A — Full Portable Build** (`installer/windows/build-portable.ps1`):
- Compiles backend TS → JS
- Builds frontend via Vite
- Runs `copy-server-bundle.cjs` (copies `dist/`, `node_modules/`, `drizzle/`, `package.json` to `runtime/server/`)
- Downloads portable Node.js to `runtime/node/`
- Verifies `better-sqlite3` loads under the portable Node (ABI check)
- Output: `dist/beacon/` with full ~80-100 MB runtime

**Path B — Slim/Installer Build** (`installer/windows/build-slim.ps1` + `installer/windows/build-installer.ps1`):
- Compiles backend TS → JS
- Builds frontend via Vite using `copy-server-bundle-slim.cjs` (copies `dist/`, `drizzle/`, `package.json`, `package-lock.json` — **skips** `node_modules/`)
- Runs `neu build --release` with `BEACON_SKIP_BUILD_CMD=1` to prevent `build-portable.ps1` from re-running
- Assembles `dist/beacon-slim/` (~2 MB)
- Optionally compiles Inno Setup `setup.iss` → `dist/Beacon-Setup-1.0.0.exe`

### File Map

| File | Role |
|---|---|
| `installer/windows/build-installer.ps1` | Top-level orchestrator: runs slim build + Inno Setup compilation |
| `installer/windows/build-slim.ps1` | Builds the 2 MB slim package to `dist/beacon-slim/` |
| `installer/windows/bootstrap.ps1` | Post-install script: downloads Node.js + runs `npm install --production` |
| `installer/windows/setup.iss` | Inno Setup definition for the Windows installer |
| `installer/windows/build-cmd-wrapper.ps1` | Wrapper for `neutralino.config.json`'s `buildCommand` — checks `BEACON_SKIP_BUILD_CMD` to skip full rebuild during slim builds |
| `vite-src/scripts/copy-server-bundle.cjs` | Full bundle script (with `node_modules/`) — used by Path A |
| `vite-src/scripts/copy-server-bundle-slim.cjs` | Slim bundle script (no `node_modules/`, ships `package-lock.json`) — used by Path B |
| `vite-src/src/serverLauncher.ts` | Spawns the backend; detects a broken/incomplete install (vs. genuine dev mode) and reports it |
| `vite-src/src/App.tsx` | Renders the persistent `setupError` banner when `serverLauncher.ts` reports a launch failure |

### Key Design Decisions

**1. Path resolution via `__dirname` (not `cwd`)**

Every runtime path in the backend uses `__dirname` (the directory of the compiled JS file), not `process.cwd()`. This means:
- `serverLauncher.ts` spawns the backend with `cwd: runtime/server/`
- `db/client.ts` finds the packaged Node.js at `runtime/node/node.exe` (up 3 levels from `dist/db/client.js`)
- `cloudflared/installer.ts` downloads to `runtime/server/bin/` (up 1 level from `dist/cloudflared/installer.js`)
- These paths are correct whether the app is in `Program Files\Beacon\` or any other directory

**2. Native addon ABI safety**

In the slim build, `node_modules` are NOT bundled at build time. They are created at install time by `bootstrap.ps1`:
```
bootstrap.ps1
  ├── 1. Download portable Node.js v24.18.0  →  runtime/node/node.exe
  │      (skipped only if what's already there is v24.18.0 exactly —
  │       existence alone isn't checked, since a stale wrong-version
  │       node.exe left over from an earlier release would otherwise
  │       be silently reused forever)
  └── 2. npm ci --omit=dev                     →  runtime/server/node_modules/
       (runs using THAT same portable node.exe, against the committed
        package-lock.json shipped alongside package.json)
       └── better-sqlite3 compiles/downloads for THIS exact Node ABI
```
ABI mismatch is **impossible** by construction. `npm ci` (not `npm install`) against a committed lockfile also means every install resolves the exact same dependency tree — `npm install` alone would let two users on different days silently get different transitive dependency versions. The `bootstrap.ps1` also verifies `better-sqlite3` loads correctly after install and provides a clear error message pointing to Visual Studio Build Tools if compilation fails.

**3. `PrivilegesRequired=lowest` and `{autopf}`**

`setup.iss` sets `PrivilegesRequired=lowest` with `DefaultDirName={autopf}\Beacon`. `{autopf}` is a "smart" Inno Setup constant: under admin privileges it resolves to `Program Files` (machine-wide), but under `PrivilegesRequired=lowest` with no elevation, it resolves to `%LOCALAPPDATA%\Programs` instead (per-user, writable without UAC). This matters because `bootstrap.ps1` writes `runtime\node\` and `runtime\server\node_modules\` into `{app}` *after* install — if `{app}` were a UAC-protected `Program Files` path and the installer ran unelevated, that write would fail for any non-admin user. The `{autopf}`/`lowest` combination sidesteps this correctly rather than needing bootstrap to self-elevate.

**4. Failure detection and surfacing**

Two independent layers now check whether the runtime actually ended up in place, since bootstrap can fail for reasons outside the app's control (no internet, antivirus quarantine, missing C++ build tools):

- **Install time** (`setup.iss`): bootstrap runs via `Exec()` in the `[Code]` section (not a declarative `[Run]` entry), so its exit code can actually be checked. A failure — or the process not launching at all — shows a `MsgBox` explaining what happened and how to retry, instead of the installer silently reporting success over a broken app.
- **Launch time** (`serverLauncher.ts` / `App.tsx`): `startServer()` used to treat "no `runtime/node/node.exe`" as unconditionally meaning dev mode, which was true for Path A but stopped being true once Path B could legitimately be *packaged but broken*. It now checks for `resources.neu` (present in every packaged build, never present under `neu run`) to tell the two apart. In a broken packaged install, it dispatches a `beacon:launch-error` window event instead of only logging to a console the user will never open; `App.tsx` listens for that and renders a persistent banner (distinct from the existing auto-dismissing WS-error banner, since nothing in the app works until this is fixed — it shouldn't disappear after 5 seconds).

**5. `neutralino.config.json` `buildCommand` wrapper**

`neu build --release` runs a `buildCommand` configured in `neutralino.config.json`. Originally this ran `build-portable.ps1` which would rebuild everything including Node.js download. The wrapper (`installer/windows/build-cmd-wrapper.ps1`) checks `$env:BEACON_SKIP_BUILD_CMD`:
- If set (`"1"`) → does nothing, exits with code 0 (used by slim/installer builds)
- If unset → runs `build-portable.ps1` as normal (used by `neu build` from command line)

This is a zero-break change for the existing workflow.

**6. `cli.copyItems` and runtime placement**

`neutralino.config.json` has `cli.copyItems: ["/runtime"]`. This copies the `./runtime` directory alongside the Neutralino binary in the final output, NOT inside `resources.neu`. This is essential because:
- Native `.node` binaries (better-sqlite3) cannot execute from inside an archive
- `node.exe` cannot execute from inside an archive
- cloudflared.exe needs real filesystem access

### Complete File Contents Reference

<neutralino.config.json>
```json
{
  "applicationId": "js.neutralino.vitetsreact",
  "version": "1.0.0",
  "defaultMode": "window",
  "documentRoot": "/vite-src/dist/",
  "url": "/",
  "port": 32100,
  "enableServer": true,
  "enableNativeAPI": true,
  "singlePageServe": true,
  "modes": {
    "window": {
      "title": "beacon",
      "width": 800,
      "height": 500,
      "minWidth": 800,
      "minHeight": 400
    }
  },
  "cli": {
    "binaryName": "beacon",
    "resourcesPath": "/vite-src/dist/",
    "copyItems": ["/runtime"],
    "frontendLibrary": {
      "buildCommand": "powershell -NoProfile -ExecutionPolicy Bypass -File ../installer/windows/build-cmd-wrapper.ps1"
    }
  }
}
```

<installer/windows/build-cmd-wrapper.ps1>
```powershell
if (-not $env:BEACON_SKIP_BUILD_CMD) {
    & (Join-Path $PSScriptRoot "build-portable.ps1")  # sibling file, same dir
}
```

<installer/windows/bootstrap.ps1> (key excerpt — version-aware skip, then reproducible install)
```powershell
if ((Test-Path $nodeExe) -and -not $Force) {
    $installedVer = ((& $nodeExe -v 2>$null) -replace "^v", "").Trim()
    if ($installedVer -eq $NodeVersion) {
        $needsDownload = $false   # else: stale version, redownload
    }
}
# ...
& $nodeExe "$nodeDir\node_modules\npm\bin\npm-cli.js" ci --omit=dev --loglevel=warn
```

<installer/windows/setup.iss>
```pascal
; 2.6 MB installer. Ships only skeleton files + package-lock.json.
; PrivilegesRequired=lowest + DefaultDirName={autopf}\Beacon -- per-user
; install path, no UAC needed for bootstrap's later writes.
;
; Post-install: bootstrap.ps1 runs via Exec() in [Code], not a declarative
; [Run] entry, so its exit code is actually checked -- a failure shows a
; MsgBox with clear next steps instead of silently "succeeding".
; Uninstaller removes runtime/node and runtime/server/node_modules (files
; bootstrap.ps1 created after install; everything Inno itself installed
; via [Files] is removed automatically). data/beacon.db is left alone.
```
(Script is ~120 lines — see actual file for full contents)

### Complete Build Trace

When `.\installer\windows\build-installer.ps1` runs:

```
build-installer.ps1
  └─ build-slim.ps1
       ├─ server: npm run build          (tsc)
       ├─ vite-src: npm run build:frontend:slim
       │    ├─ tsc -b                     (type check)
       │    ├─ vite build                 (bundle React app)
       │    └─ node scripts/copy-server-bundle-slim.cjs
       │         └─ copies server/dist/* → runtime/server/dist/
       │         └─ copies server/drizzle/* → runtime/server/drizzle/
       │         └─ copies server/package.json → runtime/server/
       │         └─ copies server/package-lock.json → runtime/server/
       │         └─ fails loudly if package-lock.json is missing
       │         └─ (skips node_modules)
       ├─ neu update                     (download Neutralino binaries)
       ├─ neu build --release            (with BEACON_SKIP_BUILD_CMD=1)
       │    ├─ buildCommand → build-cmd-wrapper.ps1 → no-op
       │    ├─ generates resources.neu
       │    ├─ copies runtime/ via cli.copyItems
       │    └─ outputs dist/beacon/beacon-win_x64.exe
       └─ assemble dist/beacon-slim/
            ├─ beacon-win_x64.exe from dist/beacon/
            ├─ resources.neu from dist/beacon/
            ├─ server/dist/ from server/
            ├─ server/drizzle/ from server/
            ├─ server/package.json from server/
            ├─ server/package-lock.json from server/ (build-slim.ps1 also
            │    fails loudly here if it's missing, same check as the
            │    slim copy script -- belt and suspenders since either
            │    could run independently)
            └─ bootstrap.ps1 from installer/windows/
  └─ ISCC setup.iss                     (Inno Setup compilation)
       └─ compresses dist/beacon-slim/* + bootstrap.ps1
       └─ [Code] Exec()'s bootstrap.ps1 at ssPostInstall, checks exit code
       └─ outputs dist/Beacon-Setup-1.0.0.exe (2.6 MB)
```

### Output Structure

`dist/Beacon-Setup-1.0.0.exe` extracts to (per-user, e.g. `%LOCALAPPDATA%\Programs\Beacon\` — see "PrivilegesRequired=lowest and {autopf}" above for why it's not `Program Files`):

```
Beacon\
├── beacon-win_x64.exe         ← Neutralino app (NL_PATH = this dir)
├── resources.neu               ← Frontend (React) bundle
├── bootstrap.ps1               ← Install script (can be deleted after)
├── runtime/
│   ├── node/
│   │   └── node.exe            ← Downloaded by bootstrap.ps1
│   └── server/
│       ├── package.json
│       ├── package-lock.json   ← Pins exact dependency versions for npm ci
│       ├── dist/               ← Compiled backend JS
│       │   ├── index.js
│       │   ├── db/client.js
│       │   ├── cloudflared/installer.js
│       │   ├── tunnels/manager.js
│       │   ├── proxy/proxy.js
│       │   ├── ws/broadcaster.js
│       │   └── jobs/rollup.js
│       ├── node_modules/        ← Created by `npm ci --omit=dev`
│       └── drizzle/            ← SQLite migrations
└── data/
    └── beacon.db               ← Created on first run
```

### Bootstrap Script Behavior (`installer/windows/bootstrap.ps1`)

1. **Skips** downloading only if `runtime/node/node.exe` exists AND its version matches `$NodeVersion` exactly (default 24.18.0) — existence alone isn't enough, since a stale wrong-version binary left over from before a version bump would otherwise be silently reused forever
2. Detects platform (x64/arm64) via `PROCESSOR_ARCHITECTURE` env var
3. Downloads from `https://nodejs.org/dist/v{version}/node-v{version}-win-{arch}.zip`
4. Extracts to `runtime/node/`
5. Runs `node.exe node_modules/npm/bin/npm-cli.js ci --omit=dev` in `runtime/server/`, against the committed `package-lock.json` — fails with a clear message if the lockfile is missing rather than silently falling back to an unpinned `npm install`
6. Verifies `better-sqlite3` loads correctly
7. Pre-downloads `cloudflared` via the app's own `ensureCloudflaredInstalled()` (reused, not duplicated in PowerShell) — not strictly required since the server also does this lazily on first tunnel creation, but avoids a ~40MB download blocking a user's first tunnel and surfaces network issues during a visible install step instead. Non-fatal if it fails.
8. On failure: prints a clear message about Visual Studio Build Tools

### Error Scenarios

- **`bootstrap.ps1` fails during install** → `setup.iss` now checks the exit code (via `[Code]`'s `Exec()`, not a declarative `[Run]` entry) and shows a `MsgBox` explaining what happened, before the install wizard finishes — it used to run-and-forget, reporting a "successful" install regardless. Most common cause: `better-sqlite3` prebuild not found for the Node version, requiring VS Build Tools; the dialog names this directly. Longer-term mitigation if this proves common in practice: pin to a Node version with broader prebuilt coverage, or pre-build `node_modules` on CI and host as a download fallback.
- **`bootstrap.ps1` never runs, or the app is launched with a genuinely broken/incomplete install** (user closed the PowerShell window, antivirus quarantined `node.exe` after install completed, etc.) → `serverLauncher.ts` detects this at launch (packaged build + missing `runtime/node/node.exe`) and `App.tsx` shows a persistent in-app banner with next steps, instead of the app doing nothing with only a console log no one will see.
- **`neu build` fails** → Usually missing dependencies or `neu` CLI not installed. Run `npm install -g @neutralinojs/neu`.
- **ISCC fails** → Inno Setup not installed. Install from jrsoftware.org or distribute `dist/beacon-slim/` as a ZIP instead.
- **`npm ci` fails because `package-lock.json` is out of sync with `package.json`** → This is `npm ci`'s job — it intentionally refuses to install rather than silently drifting. Regenerate the lockfile with `npm install` in `server/` after any dependency change and commit it.

### Changes from initial implementation

The pipeline above was implemented independently, then reviewed. Four real issues came out of that review — not stylistic nitpicks, each was a way a real user could end up with a broken or non-reproducible install:

1. **No committed lockfile.** `bootstrap.ps1` ran `npm install --production` with nothing pinning transitive dependency versions — two users installing on different days could silently get different dependency trees. Fixed: `server/package-lock.json` is now required (build fails loudly without it), shipped in the slim package, and bootstrap runs `npm ci --omit=dev` against it instead.
2. **Version-check gap in the portable Node download.** Both `bootstrap.ps1` and (separately, earlier) `build-portable.ps1`'s `setup-node-runtime.ps1` originally skipped downloading based on *existence* of `runtime/node/node.exe` alone, not whether it actually matched the pinned version. A version bump would silently leave everyone's already-installed runtime on the old version. Fixed in both: skip only if the installed version matches exactly.
3. **Installer never checked whether bootstrap actually succeeded.** The old `[Run]` entry executed `bootstrap.ps1` and moved on regardless of its exit code, so a failed bootstrap (no internet, AV quarantine, missing C++ build tools) produced an installer that reported success over a silently broken app. Fixed: bootstrap now runs via `Exec()` in `[Code]`, with the exit code checked and a `MsgBox` shown on failure.
4. **Silent failure at launch time.** `serverLauncher.ts`'s "no `runtime/node/node.exe`" check was written when that could only mean dev mode (Path A didn't exist as a separate broken-vs-working state). Once the slim installer (Path B) existed, the same absence could *also* mean a broken install, and the app would silently do nothing rather than tell the user anything. Fixed: checks for `resources.neu` to distinguish genuine dev mode from a packaged-but-broken install, and surfaces the latter as a persistent in-app banner via a new `beacon:launch-error` event that `App.tsx` listens for.

Confirmed correct as originally implemented, no changes needed: the `PrivilegesRequired=lowest` + `{autopf}` elevation handling (correctly avoids a UAC write-permission failure for `bootstrap.ps1`'s post-install writes), and `copy-server-bundle-slim.cjs`'s exclusion of `node_modules/` with proper validation of what it does need.

Still open, not yet verified: whether a prebuilt `better-sqlite3` binary reliably exists for the pinned Node version (`bootstrap.ps1`'s error-handling assumes VS Build Tools as the fallback, but this should be confirmed once rather than discovered by a user), and how Windows Defender / SmartScreen react to a small installer that downloads and executes a fresh `node.exe` post-install — worth a clean-VM test before wide release.
## Code signing (SignPath Foundation)

The Windows installer can be signed for free through the
[SignPath Foundation](https://signpath.org/) open-source programme. The release
workflow already contains the signing steps; they stay off until you set
`SIGNPATH_ENABLED`.

**One-time setup**

1. Apply at <https://signpath.org/> (Foundation / open-source programme). You
   need a public repo with an OSI licence (Beacon is MIT), at least one earlier
   release, and two-factor authentication on GitHub and SignPath. The
   application points reviewers at [CODE_SIGNING.md](./CODE_SIGNING.md).
2. When approved, in the SignPath web portal:
   - note the **Organization ID**;
   - install the **SignPath GitHub App** on this repository (it verifies that
     each signing request really came from this repo's workflow);
   - create a **Project** (slug e.g. `beacon`);
   - create an **Artifact configuration** from
     [.signpath/artifact-configuration.xml](./.signpath/artifact-configuration.xml)
     (slug `initial`);
   - use the Foundation's **signing policies** (usually `test-signing` and
     `release-signing`; release signing needs your manual approval);
   - create a CI user with **Submitter** rights and generate its **API token**.
3. In GitHub, *Settings -> Secrets and variables -> Actions*:
   - Secret: `SIGNPATH_API_TOKEN`
   - Variables: `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`,
     `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG` (if not `initial`), optionally
     `SIGNPATH_RELEASE_POLICY` / `SIGNPATH_TEST_POLICY` (if the slugs differ from
     `release-signing` / `test-signing`)
   - Finally `SIGNPATH_ENABLED` = `true`

**Each release**: push a `v*.*.*` tag. The workflow builds the installer, submits
it to SignPath and waits (up to an hour) for you to approve the request in the
SignPath portal, then attaches the signed installer to the GitHub Release.
Manual "Run workflow" runs use the test-signing policy instead, so they never
need approval.

The signed installer shows **SignPath Foundation** as its publisher. Windows
SmartScreen may still warn until the file builds reputation.

## Cutting a release

1. Pick the version `X.Y.Z` and set it in **both** `neutralino.config.json` and
   `server/package.json`. The installer's file name and the in-app version come
   from `neutralino.config.json`, not from the git tag, so they must agree: the
   workflow stops the build if the tag doesn't match.
2. Add the changes to `CHANGELOG.md`, commit, and merge to `main`.
3. Optional dry run: Actions -> *Build Installers* -> *Run workflow* on the
   branch. It builds both installers and uploads them as workflow artifacts
   without creating a Release.
4. Tag and push: `git tag vX.Y.Z` then `git push origin vX.Y.Z`. The workflow
   builds Windows and Linux and creates the GitHub Release with both attached
   (and, once SignPath is enabled, signs the Windows installer first).
