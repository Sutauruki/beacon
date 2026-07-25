#Requires -Version 5.1
<#
.SYNOPSIS
    Downloads Node.js runtime and installs npm dependencies for Beacon

.DESCRIPTION
    Run after extracting Beacon (during install or first launch) to:
    1. Download portable Node.js to runtime/node/ (if missing)
    2. Run npm ci --omit=dev in runtime/server/ (if missing)

    This keeps the installer small (~3 MB) -- Node.js (~50 MB) and
    npm packages (~20 MB) are fetched on demand from official sources.

    Can run standalone or be invoked from an Inno Setup installer.
#>
param(
    [string]$BeaconDir,
    [switch]$Force,
    [string]$NodeVersion = "24.18.0"
)

if (-not $BeaconDir) {
    $BeaconDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
}

$ErrorActionPreference = "Stop"

function Write-Step {
    param([string]$Message)
    Write-Host "`n==> $Message" -ForegroundColor Cyan -BackgroundColor Black
}

function Write-Success {
    param([string]$Message)
    Write-Host "[OK] $Message" -ForegroundColor Green
}

function Write-Warn {
    param([string]$Message)
    Write-Host "[WARN] $Message" -ForegroundColor Yellow
}

function Write-Error {
    param([string]$Message)
    Write-Host "[ERROR] $Message" -ForegroundColor Red
    exit 1
}

$nodeDir = Join-Path $BeaconDir "runtime\node"
$nodeExe = Join-Path $nodeDir "node.exe"
$serverDir = Join-Path $BeaconDir "runtime\server"
$serverModules = Join-Path $serverDir "node_modules"

# -- Step 1: Portable Node.js --

$needsDownload = $true
if ((Test-Path $nodeExe) -and -not $Force) {
    $installedVer = ((& $nodeExe -v 2>$null) -replace "^v", "").Trim()
    if ($installedVer -eq $NodeVersion) {
        Write-Success "Node.js v$NodeVersion already installed at $nodeDir"
        $needsDownload = $false
    } else {
        Write-Warn "Installed Node.js is v$installedVer, but v$NodeVersion is required -- redownloading."
        Remove-Item -Recurse -Force $nodeDir
    }
}

if ($needsDownload) {
    Write-Step "Downloading portable Node.js v$NodeVersion..."

    $platform = "win"
    $rawArch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    $arch = switch ($rawArch) {
        "AMD64"   { "x64" }
        "ARM64"   { "arm64" }
        default   { $rawArch.ToLower() }
    }

    $archive = "node-v$NodeVersion-$platform-$arch.zip"
    $url = "https://nodejs.org/dist/v$NodeVersion/$archive"
    $downloadPath = Join-Path $env:TEMP $archive

    Write-Host "Downloading $url ..."
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $ProgressPreference = 'SilentlyContinue'
    try {
        Invoke-WebRequest -Uri $url -OutFile $downloadPath -UseBasicParsing
    } catch {
        Write-Error "Failed to download Node.js: $_"
    }

    Write-Step "Extracting to $nodeDir ..."
    if (Test-Path $nodeDir) {
        Remove-Item -Recurse -Force $nodeDir
    }
    $tempDir = Join-Path $env:TEMP "node-temp-$([System.IO.Path]::GetRandomFileName())"
    Expand-Archive -Path $downloadPath -DestinationPath $tempDir
    $extracted = Get-ChildItem $tempDir -Directory | Select-Object -First 1
    Move-Item $extracted.FullName $nodeDir
    Remove-Item -Recurse -Force $tempDir
    Remove-Item -Force $downloadPath

    $ver = & $nodeExe --version
    Write-Success "Node.js $ver installed at $nodeDir"
}

# -- Step 2: npm install in server --

if ((Test-Path $serverModules) -and -not $Force) {
    Write-Success "Server dependencies already installed at $serverModules"
} else {
    if (-not (Test-Path $serverDir)) {
        Write-Warn "$serverDir not found -- skipping npm install"
    } else {
        Write-Step "Installing server dependencies via npm..."
        Push-Location $serverDir
        try {
            if (Test-Path $serverModules) {
                Remove-Item -Recurse -Force $serverModules
            }

            $lockfile = Join-Path $serverDir "package-lock.json"
            if (-not (Test-Path $lockfile)) {
                throw (
                    "package-lock.json not found in $serverDir. " +
                    "Without a committed lockfile, every user's install can " +
                    "silently resolve different transitive dependency " +
                    "versions -- regenerate it by running `npm install` in " +
                    "server/ and commit the result."
                )
            }

            Write-Host "Running npm ci --omit=dev (this may take a minute)..."
            & $nodeExe "$nodeDir\node_modules\npm\bin\npm-cli.js" ci --omit=dev --loglevel=warn
            if ($LASTEXITCODE -ne 0) {
                throw "npm ci failed (exit $LASTEXITCODE)"
            }
            Write-Success "Server dependencies installed"

            # Verify native addons load correctly (better-sqlite3, etc.)
            Write-Host "Verifying native modules..."
            $verify = & $nodeExe -e "require('better-sqlite3'); console.log('OK')" 2>&1
            if ($LASTEXITCODE -ne 0) {
                throw "Native module verification failed: $verify"
            }
            Write-Success "Native modules verified"
        } catch {
            Write-Host ""
            Write-Host "[ERROR] $_" -ForegroundColor Red
            Write-Host ""
            Write-Host "This usually means better-sqlite3 needs a C++ compiler to build." -ForegroundColor Yellow
            Write-Host "Install Visual Studio Build Tools from:" -ForegroundColor Yellow
            Write-Host "  https://visualstudio.microsoft.com/downloads/#build-tools-for-visual-studio-2022" -ForegroundColor Yellow
            Write-Host ""
            Write-Host "Select 'Desktop development with C++' workload, then re-run this script." -ForegroundColor Yellow
            Write-Host "Or add -Force to retry: .\bootstrap.ps1 -Force" -ForegroundColor Yellow
            throw
        } finally {
            Pop-Location
        }
    }
}

# -- Step 3: Pre-download cloudflared --
# Not strictly required -- the server downloads it lazily on first tunnel
# creation via ensureCloudflaredInstalled() in cloudflared/installer.ts if
# it's still missing at that point. But doing it here means a user's very
# first tunnel doesn't have to wait on a ~40MB download, and any network
# issue with cloudflare's CDN surfaces during a visible install step
# instead of silently as a slow/broken first tunnel later.
#
# Reuses the exact same function the app calls at runtime (rather than
# duplicating the download URL/logic in PowerShell) by just invoking the
# portable node.exe against the already-compiled installer.js -- same
# binary either way, one source of truth for how it's fetched.
$serverDistDir = Join-Path $serverDir "dist"
$installerModule = Join-Path $serverDistDir "cloudflared\installer.js"
if (Test-Path $installerModule) {
    Write-Step "Pre-downloading cloudflared..."
    Push-Location $serverDir
    try {
        $result = & $nodeExe -e "
            require('./dist/cloudflared/installer.js')
              .ensureCloudflaredInstalled()
              .then(() => process.exit(0))
              .catch((err) => { console.error(err.message); process.exit(1); });
        " 2>&1
        if ($LASTEXITCODE -ne 0) {
            # Non-fatal: the app will just download it lazily on first
            # tunnel instead, same as before this step existed.
            Write-Warn "Could not pre-download cloudflared -- it will be downloaded on first tunnel creation instead. ($result)"
        } else {
            Write-Success "cloudflared ready"
        }
    } finally {
        Pop-Location
    }
} else {
    Write-Warn "$installerModule not found -- skipping cloudflared pre-download (server build may be incomplete)"
}

Write-Step "Beacon bootstrap complete!"