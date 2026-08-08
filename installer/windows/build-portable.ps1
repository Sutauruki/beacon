#Requires -Version 5.1
<#
.SYNOPSIS
    Beacon Full-Stack Build Script (Portable Node Runtime)
    
    Orchestrates the complete build pipeline with portable Node.js runtime:
    1. Backend TypeScript compilation (server/src -> server/dist)
    2. Frontend Vite build (vite-src/src -> vite-src/dist)
    3. Optional: Download portable Node.js runtime

.EXAMPLE
    .\build-portable.ps1
    .\build-portable.ps1 -Clean              # Clean build
    .\build-portable.ps1 -NoNode             # Skip Node download
    .\build-portable.ps1 -BackendOnly        # Only build backend
    .\build-portable.ps1 -FrontendOnly       # Only build frontend
#>
param(
    [switch]$Clean,
    [switch]$NoNode,
    [switch]$BackendOnly,
    [switch]$FrontendOnly
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
# This script lives in installer/windows/ -- server/, vite-src/, and runtime/
# are two levels up at the repo root. $repoRoot is used for all repo-relative
# paths; $scriptDir is only used to call setup-node-runtime.ps1, which lives
# alongside this script.
$repoRoot = Split-Path -Parent (Split-Path -Parent $scriptDir)

function Write-Step {
    param([string]$Message)
    Write-Host "`n==> $Message" -ForegroundColor Cyan -BackgroundColor Black
}

function Write-Success {
    param([string]$Message)
    Write-Host "[OK] $Message" -ForegroundColor Green
}

function Write-Error {
    param([string]$Message)
    Write-Host "[ERROR] $Message" -ForegroundColor Red
    exit 1
}

# Clean up old builds
if ($Clean) {
    Write-Step "Cleaning old build artifacts..."
    
    if (Test-Path "$repoRoot/server/dist") {
        Remove-Item -Recurse -Force "$repoRoot/server/dist" | Out-Null
        Write-Success "Removed server/dist"
    }
    
    if (Test-Path "$repoRoot/vite-src/dist") {
        Remove-Item -Recurse -Force "$repoRoot/vite-src/dist" | Out-Null
        Write-Success "Removed vite-src/dist"
    }
}

# Build Backend
if (-not $FrontendOnly) {
    Write-Step "Building Backend (TypeScript -> JavaScript)"
    
    Push-Location "$repoRoot/server"
    
    if (-not (Test-Path "node_modules")) {
        Write-Host "Installing backend dependencies..."
        npm install --loglevel=error
    }
    
    Write-Host "Compiling TypeScript..."
    npm run build
    if ($LASTEXITCODE -ne 0) { Write-Error "TypeScript compilation failed" }
    Write-Success "Backend compiled to server/dist"
    
    Pop-Location
}

# Build Frontend
if (-not $BackendOnly) {
    Write-Step "Building Frontend (Vite + React)"
    
    Push-Location "$repoRoot/vite-src"
    
    if (-not (Test-Path "node_modules")) {
        Write-Host "Installing frontend dependencies..."
        npm install --loglevel=error
    }
    
    Write-Host "Building Vite bundle..."
    npm run build:frontend
    if ($LASTEXITCODE -ne 0) { Write-Error "Frontend build failed" }
    Write-Success "Frontend built to vite-src/dist"
    
    Pop-Location

    # npm run build:frontend's last step (scripts/copy-server-bundle.cjs)
    # assembles runtime/server -- confirm it actually landed before we
    # move on to the node runtime download.
    if (-not (Test-Path "$repoRoot/runtime/server/dist")) {
        Write-Error "runtime/server was not created -- check copy-server-bundle.cjs output above"
    }
    Write-Success "runtime/server assembled (via copy-server-bundle.cjs)"
}

# Download portable Node runtime. setup-node-runtime.ps1 now checks the
# installed version itself and no-ops if it already matches -- so just
# always call it rather than duplicating that check here (a shallower
# "does runtime/node exist" check here previously let a stale, wrong-version
# runtime silently survive a version bump).
if (-not $NoNode) {
    Write-Step "Setting up portable Node.js runtime"
    & "$scriptDir/setup-node-runtime.ps1"
    if ($LASTEXITCODE -ne 0) { Write-Error "Node runtime setup failed" }
}

# Sanity check: native modules like better-sqlite3 ship ABI-specific
# prebuilt binaries. This only stays green as long as the portable Node
# version in setup-node-runtime.ps1 matches whatever Node built
# server/node_modules (check with `node -v`) -- it does NOT rebuild or fix
# a mismatch, it just fails loudly here instead of leaving you to discover
# a silent ERR_DLOPEN_FAILED later inside the packaged app.
if ((Test-Path "$repoRoot/runtime/node/node.exe") -and (Test-Path "$repoRoot/runtime/server/node_modules/better-sqlite3")) {
    Write-Step "Verifying native modules against the portable Node runtime"

    $portableNode = "$repoRoot/runtime/node/node.exe"
    Push-Location "$repoRoot/runtime/server"
    $verifyOutput = & $portableNode -e "require('better-sqlite3'); console.log('better-sqlite3 loads OK')" 2>&1
    $verifyExitCode = $LASTEXITCODE
    Pop-Location

    if ($verifyExitCode -ne 0) {
        Write-Error (
            "better-sqlite3 fails to load under the portable Node runtime:`n$verifyOutput`n`n" +
            "Fix: run ``node -v`` and set that exact version as -NodeVersion in " +
            "setup-node-runtime.ps1, so the portable runtime matches whatever " +
            "Node built server/node_modules."
        )
    }
    Write-Success "better-sqlite3 verified against portable Node runtime"
}

# Pre-download cloudflared so it's already in runtime/server/dist/bin/ when
# shipped, rather than downloading lazily on first tunnel creation (same
# reasoning as the equivalent step in installer/bootstrap.ps1 for the slim
# path -- reuses the app's own ensureCloudflaredInstalled(), one source of
# truth for how it's fetched). Non-fatal if it fails: the app just falls
# back to downloading it on first tunnel, same as before this step existed.
$portableNodeForCf = "$repoRoot/runtime/node/node.exe"
$installerModule = "$repoRoot/runtime/server/dist/cloudflared/installer.js"
if ((Test-Path $portableNodeForCf) -and (Test-Path $installerModule)) {
    Write-Step "Pre-downloading cloudflared"
    Push-Location "$repoRoot/runtime/server"
    $cfResult = & $portableNodeForCf -e "
        require('./dist/cloudflared/installer.js')
          .ensureCloudflaredInstalled()
          .then(() => process.exit(0))
          .catch((err) => { console.error(err.message); process.exit(1); });
    " 2>&1
    $cfExitCode = $LASTEXITCODE
    Pop-Location

    if ($cfExitCode -ne 0) {
        Write-Host "[WARN] Could not pre-download cloudflared -- it will be downloaded on first tunnel creation instead. ($cfResult)" -ForegroundColor Yellow
    } else {
        Write-Success "cloudflared ready"
    }
}

Write-Step "FULL-STACK BUILD COMPLETE"
Write-Host ""
Write-Host "Build Summary:"
Write-Host "  Backend:       server/dist/ (TypeScript compiled)"
Write-Host "  Frontend:      vite-src/dist/ (Vite + React bundle, packed by neu build)"
Write-Host "  Runtime:       runtime/ (Portable Node.js + server bundle -- shipped via cli.copyItems)"
Write-Host ""
Write-Host "runtime/ (copied beside the exe by cli.copyItems, NOT packed into resources.neu):"
Write-Host "  node/                      (Portable Node.js 80-100 MB)"
Write-Host "  server/"
Write-Host "    dist/                    (Compiled backend)"
Write-Host "    node_modules/            (Runtime dependencies)"
Write-Host "data/beacon.db               (created on first run, next to the exe)"
Write-Host "  beacon.exe                 (Neutralino desktop app -- spawns and stops"
Write-Host "                              its own backend, see serverLauncher.ts)"
Write-Host ""
Write-Host "Next Steps:"
Write-Host "  1. (Optional) Run: neu update --latest"
Write-Host "  2. Build app: neu build"
Write-Host "  3. Test locally: neu run"
Write-Host ""
Write-Host "No system Node.js required - portable runtime handles everything!"
Write-Host ""
Write-Host "NOTE: vite-src/Beacon.ps1 and Beacon.bat are deprecated -- beacon.exe"
Write-Host "now spawns runtime/node/node.exe itself on startup (serverLauncher.ts)"
Write-Host "and stops it on window close. Safe to delete both files."