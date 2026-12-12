#Requires -Version 5.1
<#
.SYNOPSIS
    Sets up (or updates) Beacon's runtime: portable Node.js, server
    dependencies and cloudflared.

.DESCRIPTION
    Safe to run on a fresh install AND over an existing one. Every step
    first checks what is already in place and only does the work that is
    actually needed:

      1. Node.js    -- kept if it is already the required version
      2. npm deps   -- kept if package-lock.json and Node are unchanged
                       since they were installed (tracked by a stamp file);
                       reinstalled automatically after an update that
                       changed them, so the server never runs on stale or
                       mismatched native modules
      3. cloudflared -- kept if any earlier install already downloaded it

    -CheckOnly   Prints nothing and changes nothing. Exits 0 if everything
                 is already in place, 10 if work is needed. The installer
                 uses this to skip the PowerShell window entirely on a
                 typical update.
    -Force       Redo every step regardless.
    -StopOnly    Just stop any running Beacon / Node backend / cloudflared that
                 belong to this install folder, then exit. The installer runs
                 this before copying files so nothing is locked.

    Everything is logged to bootstrap.log next to this script.
#>
param(
    [string]$BeaconDir,
    [switch]$Force,
    [switch]$CheckOnly,
    [switch]$StopOnly,
    [string]$NodeVersion = "24.18.0"
)

if (-not $BeaconDir) {
    $BeaconDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
}

$ErrorActionPreference = "Stop"
$NeedsWork = 10

$nodeDir       = Join-Path $BeaconDir "runtime\node"
$nodeExe       = Join-Path $nodeDir "node.exe"
$serverDir     = Join-Path $BeaconDir "runtime\server"
$serverModules = Join-Path $serverDir "node_modules"
$lockfile      = Join-Path $serverDir "package-lock.json"
$stampFile     = Join-Path $serverModules ".beacon-stamp"
$installerJs   = Join-Path $serverDir "dist\cloudflared\installer.js"
$logPath       = Join-Path $BeaconDir "bootstrap.log"

$rawArch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
$arch = switch ($rawArch) {
    "AMD64" { "x64" }
    "ARM64" { "arm64" }
    default { $rawArch.ToLower() }
}

function Write-Step    { param([string]$m) Write-Host "`n==> $m" -ForegroundColor Cyan }
function Write-Success { param([string]$m) Write-Host "[OK] $m" -ForegroundColor Green }
function Write-Warn    { param([string]$m) Write-Host "[WARN] $m" -ForegroundColor Yellow }

# Runs a native command without letting PowerShell 5.1 turn its stderr into
# terminating errors (which `2>&1` does under $ErrorActionPreference=Stop).
# Returns the exit code only.
function Invoke-Quiet {
    param([string]$Exe, [string]$Arguments, [string]$WorkDir)
    $out = [System.IO.Path]::GetTempFileName()
    $err = [System.IO.Path]::GetTempFileName()
    try {
        $p = Start-Process -FilePath $Exe -ArgumentList $Arguments -WorkingDirectory $WorkDir `
            -NoNewWindow -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
        return $p.ExitCode
    } finally {
        Remove-Item -Force $out, $err -ErrorAction SilentlyContinue
    }
}

function Get-DepsStamp {
    if (-not (Test-Path $lockfile)) { return $null }
    $hash = (Get-FileHash -Path $lockfile -Algorithm SHA256).Hash
    return "$hash|node-$NodeVersion|$arch"
}

function Test-NodeReady {
    if (-not (Test-Path $nodeExe)) { return $false }
    $ver = (& $nodeExe -v 2>$null)
    if (-not $ver) { return $false }
    return ($ver.Trim() -replace "^v", "") -eq $NodeVersion
}

function Test-DepsReady {
    if (-not (Test-Path $serverDir)) { return $true }   # nothing to install
    if (-not (Test-Path $stampFile)) { return $false }
    $want = Get-DepsStamp
    if (-not $want) { return $false }
    if ((Get-Content -Path $stampFile -Raw).Trim() -ne $want) { return $false }
    # Stamp matches -- also prove the native addon still loads with this Node.
    return (Invoke-Quiet $nodeExe "-e `"require('better-sqlite3')`"" $serverDir) -eq 0
}

function Test-CloudflaredReady {
    if (-not (Test-Path $installerJs)) { return $true }  # incomplete build; nothing we can check
    return (Invoke-Quiet $nodeExe "-e `"process.exit(require('./dist/cloudflared/installer.js').isCloudflaredInstalled() ? 0 : 1)`"" $serverDir) -eq 0
}

function Get-File {
    param([string]$Url, [string]$Dest)
    Remove-Item -Force $Dest -ErrorAction SilentlyContinue
    # curl.exe ships with Windows 10 1803+ and shows real progress plus
    # retries; the old Invoke-WebRequest path was silent for the whole
    # download, which made slow connections look like a frozen installer.
    $curl = Join-Path $env:SystemRoot "System32\curl.exe"
    if (Test-Path $curl) {
        & $curl -L --fail --retry 5 --retry-delay 3 --progress-bar -o $Dest $Url
        if ($LASTEXITCODE -ne 0) { throw "Download failed (curl exit $LASTEXITCODE): $Url" }
    } else {
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        $ProgressPreference = "SilentlyContinue"
        Invoke-WebRequest -Uri $Url -OutFile $Dest -UseBasicParsing
    }
}

# -- Stopping what holds files open -------------------------------------------
# A leftover Node backend (Beacon closed, server still alive) keeps
# better_sqlite3.node loaded, and Windows refuses to delete a loaded DLL
# ("Access to the path 'better_sqlite3.node' is denied"). Even running this
# script as administrator can't get around that -- the process has to go.
# Win32_Process is used instead of Get-Process because it can read the path
# and command line of processes that were started elevated.
function Get-BeaconProcesses {
    $names = @("node.exe", "cloudflared.exe", "beacon-win_x64.exe")
    $root = $BeaconDir.TrimEnd("\") + "\"
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
        ($names -contains $_.Name) -and ($_.ProcessId -ne $PID) -and (
            ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) -or
            ($_.CommandLine -and $_.CommandLine.IndexOf($root, [StringComparison]::OrdinalIgnoreCase) -ge 0)
        )
    }
}

function Stop-BeaconProcesses {
    # The app window first, so it can't restart the backend we are about to stop.
    $procs = @(Get-BeaconProcesses | Sort-Object { if ($_.Name -eq "beacon-win_x64.exe") { 0 } else { 1 } })
    foreach ($p in $procs) {
        try {
            Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop
            Write-Host "Stopped $($p.Name) (PID $($p.ProcessId))"
        } catch {
            Write-Warn "Could not stop $($p.Name) (PID $($p.ProcessId)): $($_.Exception.Message)"
        }
    }
    foreach ($p in $procs) {
        try { Wait-Process -Id $p.ProcessId -Timeout 10 -ErrorAction SilentlyContinue } catch { }
    }
    return $procs.Count
}

function Get-FileLockers {
    param([string]$FileName)
    $found = @()
    foreach ($proc in Get-Process -ErrorAction SilentlyContinue) {
        try {
            if ($proc.Modules | Where-Object { $_.FileName -eq $FileName }) {
                $found += "$($proc.ProcessName) (PID $($proc.Id))"
            }
        } catch { }   # protected / exited processes: skip
    }
    return $found
}

# Deletes a folder, retrying while Windows lets go of file handles, and
# stopping Beacon's processes again part-way through. True if it is gone.
function Remove-DirWithRetry {
    param([string]$Path)
    for ($i = 1; $i -le 6; $i++) {
        try {
            Remove-Item -Recurse -Force -LiteralPath $Path -ErrorAction Stop
            return $true
        } catch {
            if (-not (Test-Path -LiteralPath $Path)) { return $true }
            if ($i -eq 3) { Stop-BeaconProcesses | Out-Null }
            Start-Sleep -Seconds 1
        }
    }
    return (-not (Test-Path -LiteralPath $Path))
}

# -- Stop-only mode (used by the installer before it copies files) ------------

if ($StopOnly) {
    Stop-BeaconProcesses | Out-Null
    exit 0
}

# -- Quick check mode (used by the installer on updates) ----------------------

if ($CheckOnly) {
    if ($Force) { exit $NeedsWork }
    if (-not (Test-NodeReady))        { exit $NeedsWork }
    if (-not (Test-DepsReady))        { exit $NeedsWork }
    if (-not (Test-CloudflaredReady)) { exit $NeedsWork }
    exit 0
}

# -- Full run -----------------------------------------------------------------

try { Start-Transcript -Path $logPath -Force | Out-Null } catch { }

try {
    Write-Host "Beacon runtime setup" -ForegroundColor Cyan
    Write-Host "Folder: $BeaconDir"

    # Anything left running from the previous version holds runtime files open.
    if ((Stop-BeaconProcesses) -gt 0) { Write-Host "Stopped the running Beacon so it can be updated." }

    # Step 1: portable Node.js
    if ((-not $Force) -and (Test-NodeReady)) {
        Write-Success "Node.js v$NodeVersion already installed -- keeping it"
    } else {
        Write-Step "Downloading Node.js v$NodeVersion..."
        $archive  = "node-v$NodeVersion-win-$arch.zip"
        $zipPath  = Join-Path $env:TEMP $archive
        Get-File "https://nodejs.org/dist/v$NodeVersion/$archive" $zipPath

        Write-Step "Extracting..."
        $tempDir = Join-Path $env:TEMP "beacon-node-$([System.IO.Path]::GetRandomFileName())"
        New-Item -ItemType Directory -Path $tempDir | Out-Null
        $tar = Join-Path $env:SystemRoot "System32\tar.exe"
        if (Test-Path $tar) {
            & $tar -xf $zipPath -C $tempDir          # far faster than Expand-Archive
            if ($LASTEXITCODE -ne 0) { throw "Could not extract Node.js (tar exit $LASTEXITCODE)" }
        } else {
            Expand-Archive -Path $zipPath -DestinationPath $tempDir
        }
        $extracted = Get-ChildItem $tempDir -Directory | Select-Object -First 1

        if (Test-Path $nodeDir) {
            if (-not (Remove-DirWithRetry $nodeDir)) {
                throw "Couldn't replace the old Node.js runtime: something still has it open. Close Beacon (and end any node.exe from the Beacon folder in Task Manager), then run setup again."
            }
        }
        New-Item -ItemType Directory -Force -Path (Split-Path $nodeDir) | Out-Null
        Move-Item $extracted.FullName $nodeDir
        Remove-Item -Recurse -Force $tempDir, $zipPath -ErrorAction SilentlyContinue
        Write-Success "Node.js $(& $nodeExe --version) installed"
    }

    # Step 2: server dependencies
    if ((-not $Force) -and (Test-DepsReady)) {
        Write-Success "Server dependencies already installed -- keeping them"
    } elseif (-not (Test-Path $serverDir)) {
        Write-Warn "$serverDir not found -- skipping dependency install"
    } else {
        Write-Step "Installing server dependencies (this can take a minute)..."
        if (-not (Test-Path $lockfile)) {
            throw "package-lock.json not found in $serverDir. Reinstall Beacon with a complete installer."
        }
        Push-Location $serverDir
        try {
            $npmCommand = "ci"
            if ((Test-Path $serverModules) -and (-not (Remove-DirWithRetry $serverModules))) {
                $locked = Get-FileLockers (Join-Path $serverModules "better-sqlite3\build\Release\better_sqlite3.node")
                if ($locked.Count -gt 0) { Write-Warn "Held open by: $($locked -join ', ')" }
                # Last resort: let npm repair the existing folder in place (it only
                # replaces what differs) rather than failing the whole update.
                Write-Warn "Couldn't clear the old dependencies, so updating them in place instead."
                $npmCommand = "install"
            }
            & $nodeExe "$nodeDir\node_modules\npm\bin\npm-cli.js" $npmCommand --omit=dev --loglevel=warn
            if ($LASTEXITCODE -ne 0) { throw "npm $npmCommand failed (exit $LASTEXITCODE)" }

            Write-Host "Verifying native modules..."
            if ((Invoke-Quiet $nodeExe "-e `"require('better-sqlite3')`"" $serverDir) -ne 0) {
                throw "better-sqlite3 failed to load. It probably needs a C++ compiler: install 'Desktop development with C++' from Visual Studio Build Tools, then run setup again."
            }
            Set-Content -Path $stampFile -Value (Get-DepsStamp) -NoNewline
            Write-Success "Server dependencies installed"
        } finally {
            Pop-Location
        }
    }

    # Step 3: cloudflared (non-fatal -- the app can fetch it on first run)
    if ((-not $Force) -and (Test-CloudflaredReady)) {
        Write-Success "cloudflared already present -- keeping it"
    } else {
        Write-Step "Downloading cloudflared (once per user, kept across updates)..."
        Push-Location $serverDir
        try {
            & $nodeExe -e "require('./dist/cloudflared/installer.js').startCloudflaredSetup().then(function(p){ console.log('cloudflared ready: ' + p); process.exit(0); }).catch(function(e){ console.error(e.message); process.exit(1); })"
            if ($LASTEXITCODE -ne 0) {
                Write-Warn "Couldn't download cloudflared now. Beacon will download it the first time it starts, and shows the progress."
            } else {
                Write-Success "cloudflared ready"
            }
        } finally {
            Pop-Location
        }
    }

    Write-Step "Beacon setup complete."
    try { Stop-Transcript | Out-Null } catch { }
    exit 0
} catch {
    Write-Host ""
    Write-Host "[ERROR] $_" -ForegroundColor Red
    Write-Host "Details were saved to: $logPath" -ForegroundColor Yellow
    try { Stop-Transcript | Out-Null } catch { }
    Write-Host ""
    # Keep the window readable instead of flashing shut.
    Read-Host "Press Enter to close"
    exit 1
}
