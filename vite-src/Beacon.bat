@echo off
REM Beacon.bat — Windows launcher for Beacon desktop app
REM Delegates to Beacon.ps1 which uses portable Node runtime

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Beacon.ps1"