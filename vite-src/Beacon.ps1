# Beacon.ps1 — the actual entry point for running Beacon.
# Starts the Fastify server using portable Node runtime, waits for it to be ready,
# launches the Beacon window, and stops the server when the window closes.

$root = $PSScriptRoot
$nodeExe = "$root\..\node\node.exe"

# Verify portable Node exists
if (-not (Test-Path $nodeExe)) {
    Write-Host "ERROR: Portable Node runtime not found at $nodeExe" -ForegroundColor Red
    Write-Host "Please run: npm run setup" -ForegroundColor Yellow
    exit 1
}

# Start the server in the background, no visible console window
$serverProcess = Start-Process -FilePath $nodeExe `
  -ArgumentList "..\server\dist\index.js" `
  -WorkingDirectory $root `
  -PassThru `
  -WindowStyle Hidden

Write-Host "Beacon server starting (PID $($serverProcess.Id)) using portable Node..." -ForegroundColor Green

# Give it a moment to actually start listening before launching the UI.
# Not a health check — just a simple fixed delay, good enough for local use.
Start-Sleep -Seconds 2

# Launch Beacon itself and wait here until the window is closed
Start-Process -FilePath "$root\beacon.exe" -Wait

# Window closed — stop the server so it doesn't linger in the background
Write-Host "Beacon closed — stopping server..." -ForegroundColor Green
Stop-Process -Id $serverProcess.Id -Force -ErrorAction SilentlyContinue