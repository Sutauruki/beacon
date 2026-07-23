# Wrapper for neutralino.config.json's buildCommand.
# When BEACON_SKIP_BUILD_CMD is set (e.g. by build-slim.ps1),
# this does nothing — allowing `neu build` to run without
# triggering the full build-portable.ps1 pipeline.
#
# `neu build` runs buildCommand with cwd = vite-src/ (per
# neutralino.config.json's frontendLibrary.projectPath), NOT this script's
# own location -- so ".\build-portable.ps1" resolved to
# vite-src\build-portable.ps1, which doesn't exist. Anchor on $PSScriptRoot
# instead: this file lives in installer/, build-portable.ps1 is one level
# up at the repo root.
$ErrorActionPreference = "Stop"

if (-not $env:BEACON_SKIP_BUILD_CMD) {
    $buildScript = Join-Path $PSScriptRoot "..\build-portable.ps1"
    if (-not (Test-Path $buildScript)) {
        Write-Host "[ERROR] build-portable.ps1 not found at $buildScript" -ForegroundColor Red
        exit 1
    }

    & $buildScript
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERROR] build-portable.ps1 failed (exit $LASTEXITCODE)" -ForegroundColor Red
        exit 1
    }
}