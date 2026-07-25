#Requires -Version 5.1
<#
.SYNOPSIS
    Downloads and sets up portable Node.js runtime for Beacon

.DESCRIPTION
    Downloads Node.js runtime (v24.18.0 LTS) as a standalone archive and extracts it
    to ./runtime/node/ so Beacon can run without requiring a system-wide Node.js
    installation. Pinned to match whatever Node builds server/node_modules on
    this machine -- native modules like better-sqlite3 ship ABI-specific
    binaries, so this version MUST track server/'s actual Node version (check
    with `node -v`), not an arbitrary LTS pin.

    Supports: Windows, macOS, Linux (from any platform)

.PARAMETER NodeVersion
    Node.js version to download (default: 24.18.0)

.PARAMETER Force
    Re-download even if runtime/node already exists and matches NodeVersion

.EXAMPLE
    .\setup-node-runtime.ps1
    .\setup-node-runtime.ps1 -Force
#>
param(
    [string]$NodeVersion = "24.18.0",
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
# This script lives in installer/windows/ -- runtime/node/ (Neutralino's
# cli.copyItems path) must land at the repo root, two levels up, not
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

$nodeDir = Join-Path $repoRoot "runtime\node"
$nodeExePath = Join-Path $nodeDir "node.exe"

# Check if already installed AND matches the requested version. Checking
# existence alone caused exactly the bug that led here: runtime/node stuck
# on an old pinned version, silently never redownloaded on -Clean rebuilds,
# while server/node_modules' native bindings expected the new one.
if ((Test-Path $nodeExePath) -and -not $Force) {
    $installedVersion = (& $nodeExePath -v) -replace "^v", ""
    if ($installedVersion -eq $NodeVersion) {
        Write-Success "Node.js v$NodeVersion already installed at $nodeDir"
        exit 0
    }
    Write-Host "Installed Node.js is v$installedVersion, but v$NodeVersion is required -- redownloading."
}

# Determine platform and arch. [System.Runtime.InteropServices.RuntimeInformation]
# is a PowerShell 7+ (pwsh, .NET Core) API -- under Windows PowerShell 5.1
# (powershell.exe, .NET Framework) it silently resolves to $null instead of
# throwing, so use environment variables / automatic variables instead,
# which behave consistently across both editions.
if ($env:OS -eq "Windows_NT") {
    $platform = "win"
    $rawArch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    $arch = switch ($rawArch) {
        "AMD64"   { "x64" }
        "ARM64"   { "arm64" }
        default   { $rawArch.ToLower() }
    }
    $osType = "Windows"
} elseif ($IsMacOS) {
    $platform = "darwin"
    $arch = if ((uname -m) -eq "arm64") { "arm64" } else { "x64" }
    $osType = "Darwin"
} elseif ($IsLinux) {
    $platform = "linux"
    $arch = if ((uname -m) -eq "aarch64") { "arm64" } else { "x64" }
    $osType = "Linux"
} else {
    Write-Error "Unsupported platform"
}

Write-Step "Detecting platform: $osType ($arch)"
$archSuffix = $arch
if ($archSuffix -ne "x64" -and $archSuffix -ne "arm64") {
    Write-Error "Unsupported architecture: $archSuffix"
}

$filename = "node-v$NodeVersion-$platform-$archSuffix"
if ($platform -eq "win") {
    $archive = "$filename.zip"
} else {
    $archive = "$filename.tar.xz"
}

$url = "https://nodejs.org/dist/v$NodeVersion/$archive"
$downloadPath = Join-Path $repoRoot $archive

Write-Step "Downloading Node.js v$NodeVersion"
Write-Host "Platform: $platform-$archSuffix"
Write-Host "From: $url"

# Download
try {
    # Use TLS 1.2+
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -Uri $url -OutFile $downloadPath -UseBasicParsing
    Write-Success "Downloaded $archive"
} catch {
    Write-Error "Failed to download: $_"
}

# Extract
Write-Step "Extracting Node.js runtime"

if ($platform -eq "win") {
    # Windows: .zip
    $tempDir = Join-Path $repoRoot "node-temp"
    if (Test-Path $tempDir) {
        Remove-Item -Recurse -Force $tempDir
    }
    
    Expand-Archive -Path $downloadPath -DestinationPath $tempDir
    
    # Move extracted folder to ./node
    $extractedDir = Get-ChildItem -Path $tempDir -Directory | Select-Object -First 1
    if (Test-Path $nodeDir) {
        Remove-Item -Recurse -Force $nodeDir
    }
    Move-Item -Path $extractedDir.FullName -Destination $nodeDir
    Remove-Item -Recurse -Force $tempDir
} else {
    # macOS/Linux: .tar.xz
    if (Test-Path $nodeDir) {
        Remove-Item -Recurse -Force $nodeDir
    }
    
    tar -xf $downloadPath
    $extractedDir = Get-ChildItem -Path $repoRoot -Name -Filter "node-v*" -Directory | Select-Object -First 1
    Move-Item -Path (Join-Path $repoRoot $extractedDir) -Destination $nodeDir
}

# Cleanup
Remove-Item -Force $downloadPath

Write-Success "Node.js extracted to $nodeDir"

# Verify
$nodePath = if ($platform -eq "win") {
    Join-Path $nodeDir "node.exe"
} else {
    Join-Path $nodeDir "bin" "node"
}

if (Test-Path $nodePath) {
    $version = & $nodePath --version
    Write-Success "Node.js installed: $version"
    Write-Host "Ready to use Beacon!"
} else {
    Write-Error "Installation verification failed - node not found at $nodePath"
}