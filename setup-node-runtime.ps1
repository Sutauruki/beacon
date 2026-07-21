#Requires -Version 5.1
<#
.SYNOPSIS
    Downloads and sets up portable Node.js runtime for Beacon

.DESCRIPTION
    Downloads Node.js runtime (v20.11.0 LTS) as a standalone archive and extracts it
    to the root directory as ./node/ folder. This enables Beacon to run without
    requiring a system-wide Node.js installation.

    Supports: Windows, macOS, Linux (from any platform)

.PARAMETER NodeVersion
    Node.js version to download (default: 20.11.0)

.PARAMETER Force
    Re-download even if ./node already exists

.EXAMPLE
    .\setup-node-runtime.ps1
    .\setup-node-runtime.ps1 -Force
#>
param(
    [string]$NodeVersion = "20.11.0",
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition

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

$nodeDir = Join-Path $scriptDir "node"

# Check if already installed
if ((Test-Path $nodeDir) -and -not $Force) {
    Write-Success "Node.js runtime already exists at $nodeDir"
    Write-Host "Run with -Force to re-download"
    exit 0
}

# Determine platform and URL
$osType = [System.Runtime.InteropServices.RuntimeInformation]::OSDescription
$arch = [System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture.ToString().ToLower()

Write-Step "Detecting platform: $osType ($arch)"

if ($osType -match "Windows") {
    $platform = "win"
} elseif ($osType -match "Linux") {
    $platform = "linux"
} elseif ($osType -match "Darwin") {
    $platform = "darwin"
} else {
    Write-Error "Unsupported OS: $osType"
}

# Map architecture
if ($arch -eq "x64") {
    $archSuffix = "x64"
} elseif ($arch -eq "arm64") {
    $archSuffix = "arm64"
} else {
    Write-Error "Unsupported architecture: $arch"
}

$filename = "node-v$NodeVersion-$platform-$archSuffix"
if ($platform -eq "win") {
    $archive = "$filename.zip"
} else {
    $archive = "$filename.tar.xz"
}

$url = "https://nodejs.org/dist/v$NodeVersion/$archive"
$downloadPath = Join-Path $scriptDir $archive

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
    $tempDir = Join-Path $scriptDir "node-temp"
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
    $extractedDir = Get-ChildItem -Path $scriptDir -Name -Filter "node-v*" -Directory | Select-Object -First 1
    Move-Item -Path (Join-Path $scriptDir $extractedDir) -Destination $nodeDir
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
