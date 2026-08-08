#Requires -Version 5.1
<#
.SYNOPSIS
    Builds a slim Beacon distribution for the installer

.DESCRIPTION
    Builds the frontend and backend but omits portable Node.js and
    server/node_modules/ — those are downloaded at install time by
    bootstrap.ps1 (or via Inno Setup's post-install step).

    Output goes to dist/beacon-slim/windows/, ready to be picked up by the
    installer builder (setup.iss script or manual packaging). A zip of
    that folder is also created alongside it, named with the app version
    from neutralino.config.json's "version" field -- the single source of
    truth for app version (it's also what Neutralino exposes to the
    frontend as NL_APPVERSION, so there's nothing new to keep in sync).

    Usage:
        .\installer\windows\build-slim.ps1               # full slim build
        .\installer\windows\build-slim.ps1 -Clean        # clean first
        .\installer\windows\build-slim.ps1 -SkipBuild    # just assemble slim output
#>
param(
    [switch]$Clean,
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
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

$version = (Get-Content "$repoRoot\neutralino.config.json" -Raw | ConvertFrom-Json).version
# Per-OS subfolder -- never overwrites another platform's slim build, so
# both can exist side by side (e.g. when built on different machines and
# collected into one dist/ for a release).
$slimDir = Join-Path $repoRoot "dist\beacon-slim\windows"

if ($Clean) {
    Write-Step "Cleaning dist/beacon-slim/windows and old build artifacts..."
    if (Test-Path $slimDir) { Remove-Item -Recurse -Force $slimDir }
    if (Test-Path "$repoRoot\server\dist") { Remove-Item -Recurse -Force "$repoRoot\server\dist" }
    if (Test-Path "$repoRoot\vite-src\dist") { Remove-Item -Recurse -Force "$repoRoot\vite-src\dist" }
}

# ---------- Build backend ----------
if (-not $SkipBuild) {
    Write-Step "Building backend (TypeScript -> JavaScript)..."
    Push-Location "$repoRoot\server"
    if (-not (Test-Path "node_modules")) { npm install --loglevel=error }
    npm run build
    if ($LASTEXITCODE -ne 0) { Write-Error "Backend build failed" }
    Pop-Location
    Write-Success "Backend compiled"

    # ---------- Build frontend (slim variant -- no node_modules) ----------
    Write-Step "Building frontend (Vite + React, slim)..."
    Push-Location "$repoRoot\vite-src"
    if (-not (Test-Path "node_modules")) { npm install --loglevel=error }
    npm run build:frontend:slim
    if ($LASTEXITCODE -ne 0) { Write-Error "Frontend build failed" }
    Pop-Location
    Write-Success "Frontend built"

    # ---------- Neutralino build (skip the buildCommand) ----------
    Write-Step "Building Neutralino desktop app..."
    Push-Location $repoRoot
    & "neu" "update" "--latest"
    $env:BEACON_SKIP_BUILD_CMD = "1"
    & "neu" "build" "--release"
    Remove-Item Env:\BEACON_SKIP_BUILD_CMD -ErrorAction SilentlyContinue
    Pop-Location
    Write-Success "Neutralino app built to dist/beacon/"
}

# ---------- Assemble slim package ----------
Write-Step "Assembling slim package at $slimDir ..."
if (Test-Path $slimDir) { Remove-Item -Recurse -Force $slimDir }
New-Item -ItemType Directory -Path $slimDir -Force | Out-Null
New-Item -ItemType Directory -Path "$slimDir\runtime\server" -Force | Out-Null

# Copy Neutralino exe and resources
Copy-Item "$repoRoot\dist\beacon\beacon-win_x64.exe" $slimDir
Copy-Item "$repoRoot\dist\beacon\resources.neu" $slimDir

# Copy compiled backend JS + drizzle migrations + package.json (NO node_modules)
Copy-Item -Recurse "$repoRoot\server\dist" "$slimDir\runtime\server\dist"
Copy-Item -Recurse "$repoRoot\server\drizzle" "$slimDir\runtime\server\drizzle"
Copy-Item "$repoRoot\server\package.json" "$slimDir\runtime\server\package.json"

$serverLockfile = "$repoRoot\server\package-lock.json"
if (-not (Test-Path $serverLockfile)) {
    Write-Error (
        "server\package-lock.json not found. bootstrap.ps1 runs " +
        "'npm ci --omit=dev' at install time, which requires a committed " +
        "lockfile for reproducible installs. Run 'npm install' in server/ " +
        "and commit the resulting package-lock.json."
    )
}
Copy-Item $serverLockfile "$slimDir\runtime\server\package-lock.json"

# Copy bootstrap script alongside the app
Copy-Item "$scriptDir\bootstrap.ps1" $slimDir

# Calculate size
$totalBytes = Get-ChildItem -Recurse $slimDir | Where-Object { -not $_.PSIsContainer } | Measure-Object -Property Length -Sum
$totalMB = [math]::Round($totalBytes.Sum / 1MB, 1)

Write-Success "Slim package ready at $slimDir ($totalMB MB)"

# ---------- Zip it ----------
$zipPath = Join-Path $repoRoot "dist\beacon-slim\beacon-$version-windows-slim.zip"
if (Test-Path $zipPath) { Remove-Item -Force $zipPath }
Compress-Archive -Path "$slimDir\*" -DestinationPath $zipPath
Write-Success "Zipped to $zipPath"

Write-Host ""
Write-Host "Contents:"
Get-ChildItem $slimDir -Recurse | Where-Object { -not $_.PSIsContainer } | ForEach-Object {
    $size = "{0,8:N1} KB" -f ($_.Length / 1KB)
    Write-Host "  $size  $($_.FullName.Substring($slimDir.Length + 1))"
}
Write-Host ""
Write-Host "The installer will also need bootstrap.ps1 alongside."
Write-Host "At install time, bootstrap.ps1 downloads:"
Write-Host "  - runtime/node/        (portable Node.js ~50 MB)"
Write-Host "  - runtime/server/node_modules/  (npm packages ~20 MB)"