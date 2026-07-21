#Requires -Version 5.1
<#
.SYNOPSIS
    Beacon Full-Stack Build Script
    
    Orchestrates the complete build pipeline:
    1. Backend TypeScript compilation (server/src -> server/dist)
    2. Backend binary packaging with pkg (server/dist -> bin/)
    3. Frontend Vite build (vite-src/src -> vite-src/dist)
    4. Neutralino packaging for distribution

.EXAMPLE
    .\build.ps1
    .\build.ps1 -Clean              # Clean build (remove dist/bin directories)
    .\build.ps1 -BackendOnly        # Only build backend binaries
    .\build.ps1 -FrontendOnly       # Only build frontend
#>
param(
    [switch]$Clean,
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
    Write-Host "✓ $Message" -ForegroundColor Green
}

function Write-Error {
    param([string]$Message)
    Write-Host "✗ $Message" -ForegroundColor Red
    exit 1
}

# Clean up old builds
if ($Clean) {
    Write-Step "Cleaning old build artifacts..."
    
    # Remove backend dist and binaries
    if (Test-Path "$scriptDir/server/dist") {
        Remove-Item -Recurse -Force "$scriptDir/server/dist" | Out-Null
        Write-Success "Removed server/dist"
    }
    
    if (Test-Path "$scriptDir/bin") {
        Remove-Item -Recurse -Force "$scriptDir/bin" | Out-Null
        Write-Success "Removed bin/ directory"
    }
    
    # Remove frontend dist
    if (Test-Path "$scriptDir/vite-src/dist") {
        Remove-Item -Recurse -Force "$scriptDir/vite-src/dist" | Out-Null
        Write-Success "Removed vite-src/dist"
    }
}

# Build Backend
if (-not $FrontendOnly) {
    Write-Step "Building Backend (TypeScript → JavaScript)"
    
    Push-Location "$scriptDir/server"
    
    # Install dependencies if needed
    if (-not (Test-Path "node_modules")) {
        Write-Host "Installing backend dependencies..."
        npm install --loglevel=error
    }
    
    # Compile TypeScript
    Write-Host "Compiling TypeScript..."
    npm run build
    if ($LASTEXITCODE -ne 0) { Write-Error "TypeScript compilation failed" }
    Write-Success "Backend TypeScript compiled to server/dist"
    
    Write-Step "Bundling Backend with pkg (platform-specific binaries)"
    npm run bundle:prod
    if ($LASTEXITCODE -ne 0) { Write-Error "pkg bundling failed" }
    Write-Success "Backend binaries packaged to bin/"
    
    # Verify binaries were created
    $binaries = @("server-win-x64.exe", "server-linux-x64", "server-macos-x64", "server-macos-arm64")
    foreach ($binary in $binaries) {
        if (Test-Path "../bin/$binary") {
            Write-Host "  ✓ $binary"
        } else {
            Write-Host "  ⚠ $binary (not found on this platform)"
        }
    }
    
    Pop-Location
}

# Build Frontend
if (-not $BackendOnly) {
    Write-Step "Building Frontend (Vite + React)"
    
    Push-Location "$scriptDir/vite-src"
    
    # Install dependencies if needed
    if (-not (Test-Path "node_modules")) {
        Write-Host "Installing frontend dependencies..."
        npm install --loglevel=error
    }
    
    # TypeScript check
    Write-Host "Type-checking TypeScript..."
    npm run tsc 2>&1 | Where-Object { $_ -match "error" } | ForEach-Object { Write-Host $_ -ForegroundColor Yellow }
    
    # Build frontend
    Write-Host "Building Vite bundle..."
    npm run build:frontend
    if ($LASTEXITCODE -ne 0) { Write-Error "Frontend build failed" }
    Write-Success "Frontend built to vite-src/dist"
    
    Pop-Location
}

Write-Step "✓ Full-Stack Build Complete!"
Write-Host @"

Build Summary:
- Backend: server/dist/ (TypeScript compiled) → bin/ (platform binaries)
- Frontend: vite-src/dist/ (Vite + React bundle)
- Neutralino: Ready for packaging

Next Steps:
1. (Optional) Run 'neu update' to update Neutralino resources
2. Run 'neu build' to package the desktop app
3. Run 'neu run' to test the application locally

Platform-specific binaries in bin/:
  Windows:    server-win-x64.exe
  Linux:      server-linux-x64
  macOS ARM:  server-macos-arm64
  macOS Intel: server-macos-x64
"@
