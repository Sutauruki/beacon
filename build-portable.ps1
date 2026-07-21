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
    
    if (Test-Path "$scriptDir/server/dist") {
        Remove-Item -Recurse -Force "$scriptDir/server/dist" | Out-Null
        Write-Success "Removed server/dist"
    }
    
    if (Test-Path "$scriptDir/vite-src/dist") {
        Remove-Item -Recurse -Force "$scriptDir/vite-src/dist" | Out-Null
        Write-Success "Removed vite-src/dist"
    }
}

# Build Backend
if (-not $FrontendOnly) {
    Write-Step "Building Backend (TypeScript -> JavaScript)"
    
    Push-Location "$scriptDir/server"
    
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
    
    Push-Location "$scriptDir/vite-src"
    
    if (-not (Test-Path "node_modules")) {
        Write-Host "Installing frontend dependencies..."
        npm install --loglevel=error
    }
    
    Write-Host "Building Vite bundle..."
    npm run build:frontend
    if ($LASTEXITCODE -ne 0) { Write-Error "Frontend build failed" }
    Write-Success "Frontend built to vite-src/dist"
    
    Pop-Location
}

# Download portable Node runtime
if (-not $NoNode) {
    Write-Step "Setting up portable Node.js runtime"
    
    if (-not (Test-Path "$scriptDir/node")) {
        Write-Host "Downloading Node.js v20.11.0..."
        & "$scriptDir/setup-node-runtime.ps1"
        if ($LASTEXITCODE -ne 0) { Write-Error "Node runtime setup failed" }
    } else {
        Write-Success "Node.js runtime already available at $scriptDir/node"
    }
}

Write-Step "FULL-STACK BUILD COMPLETE"
Write-Host ""
Write-Host "Build Summary:"
Write-Host "  Backend:       server/dist/ (TypeScript compiled)"
Write-Host "  Frontend:      vite-src/dist/ (Vite + React bundle)"
Write-Host "  Node Runtime:  ./node/ (Portable Node.js v20)"
Write-Host "  Launcher:      vite-src/Beacon.ps1 + Beacon.bat"
Write-Host ""
Write-Host "Distribution Contents:"
Write-Host "  node/                      (Portable Node.js 80-100 MB)"
Write-Host "  server/"
Write-Host "    dist/                    (Compiled backend)"
Write-Host "    node_modules/            (Runtime dependencies)"
Write-Host "    beacon.db                (SQLite database)"
Write-Host "  vite-src/"
Write-Host "    dist/                    (React bundle)"
Write-Host "    Beacon.ps1               (PowerShell launcher)"
Write-Host "    Beacon.bat               (Windows launcher)"
Write-Host "  beacon.exe                 (Neutralino desktop app)"
Write-Host ""
Write-Host "Next Steps:"
Write-Host "  1. (Optional) Run: neu update"
Write-Host "  2. Build app: neu build"
Write-Host "  3. Test locally: neu run"
Write-Host "  4. Or test direct: .\vite-src\Beacon.ps1"
Write-Host ""
Write-Host "Testing Backend Directly:"
Write-Host "  cd vite-src"
Write-Host "  .\Beacon.ps1"
Write-Host "  # Or"
Write-Host "  .\Beacon.bat"
Write-Host ""
Write-Host "No system Node.js required - portable runtime handles everything!"
