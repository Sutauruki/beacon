#Requires -Version 5.1
<#
.SYNOPSIS
    Builds the Beacon lightweight installer from end to end

.DESCRIPTION
    1. Builds the slim app package (dist/beacon-slim/windows/)
    2. Compiles the Inno Setup installer (dist/Beacon-Setup-*.exe)

    Prerequisites:
      - Inno Setup 6+ with ISCC.exe in PATH
        (https://jrsoftware.org/isinfo.php)
      - Node.js >= 20
      - Neutralino CLI (neu)
#>

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$repoRoot = Split-Path -Parent (Split-Path -Parent $scriptDir)
$version = (Get-Content "$repoRoot\neutralino.config.json" -Raw | ConvertFrom-Json).version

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

# Step 1: Build the slim package
Write-Step "Building slim Beacon package..."
& "$scriptDir\build-slim.ps1" -Clean
if ($LASTEXITCODE -ne 0) { Write-Error "Slim build failed" }

# Step 2: Check for Inno Setup
# Get-Command only checks PATH -- Inno Setup's own installer does NOT add
# itself to PATH by default (a well-known quirk, not specific to any one
# machine), so relying on PATH alone reports "not found" even with Inno
# Setup correctly installed. Fall back to checking common install
# locations directly.
$iscc = Get-Command "ISCC.exe" -ErrorAction SilentlyContinue
if (-not $iscc) {
    $candidates = @(
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
        "${env:ProgramFiles(x86)}\Inno Setup 7\ISCC.exe",
        "${env:ProgramFiles(x86)}\Inno Setup 5\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 7\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 5\ISCC.exe"
    )
    $foundPath = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($foundPath) {
        $iscc = [PSCustomObject]@{ Source = $foundPath }
    }
}

if (-not $iscc) {
    Write-Error (
        "ISCC.exe (Inno Setup) not found in PATH or common install locations.`n" +
        "Install Inno Setup 6+ from https://jrsoftware.org/isinfo.php`n" +
        "or manually compile setup.iss with the Inno Setup IDE.`n" +
        "The slim package is already built at dist/beacon-slim/windows/ -- " +
        "you can ship it as a ZIP with bootstrap.ps1 alongside."
    )
}
Write-Success "Found ISCC.exe at $($iscc.Source)"

# Step 3: Compile Inno Setup installer
Write-Step "Compiling Inno Setup installer..."
Push-Location $scriptDir
& $iscc.Source "/DMyAppVersion=$version" "setup.iss"
if ($LASTEXITCODE -ne 0) { Write-Error "Inno Setup compilation failed" }
Pop-Location

Write-Success "Installer built!"
$installer = Get-ChildItem "$scriptDir\..\..\dist\Beacon-Setup-*.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($installer) {
    $size = "{0:N1} MB" -f ($installer.Length / 1MB)
    Write-Host "  $($installer.Name) - $size"
}