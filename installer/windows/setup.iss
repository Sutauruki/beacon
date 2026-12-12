; Beacon Lightweight Installer for Windows
; Requires Inno Setup 6+ (https://jrsoftware.org/isinfo.php)
; Compile with: ISCC.exe setup.iss
;
; To build the slim package first:
;   .\installer\windows\build-slim.ps1
; Then compile this script — the [Files] section picks up dist/beacon-slim/windows/.

#define MyAppName "Beacon"
; Overridden via ISCC's /DMyAppVersion=x.y.z (see build-installer.ps1) --
; the fallback here only matters if someone compiles this directly without
; going through that script.
#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif
#define MyAppPublisher "Sutauruki"
#define MyAppURL "https://github.com/sutauruki/beacon"
#define MyAppExeName "beacon-win_x64.exe"

[Setup]
AppId={{B3E8F1A2-5D7C-4A9F-9B2E-1C3D5E7F8A0B}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputDir=..\..\dist
OutputBaseFilename=Beacon-Setup-{#MyAppVersion}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\{#MyAppExeName}
PrivilegesRequired=lowest
; Updating over an existing install: have Inno close a running Beacon first
; instead of failing on locked files (PrepareToInstall below also stops the
; Node backend and any cloudflared it started).
CloseApplications=yes
RestartApplications=no
; Smallest possible installer — Node.js + npm packages downloaded post-install
DiskSpanning=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional icons:"

[Files]
; The Neutralino desktop app
Source: "..\..\dist\beacon-slim\windows\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\dist\beacon-slim\windows\resources.neu"; DestDir: "{app}"; Flags: ignoreversion

; Backend server (compiled JS only — no node_modules, installed post-install)
Source: "..\..\dist\beacon-slim\windows\runtime\server\dist\*"; DestDir: "{app}\runtime\server\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\..\dist\beacon-slim\windows\runtime\server\drizzle\*"; DestDir: "{app}\runtime\server\drizzle"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\..\dist\beacon-slim\windows\runtime\server\package.json"; DestDir: "{app}\runtime\server"; Flags: ignoreversion
Source: "..\..\dist\beacon-slim\windows\runtime\server\package-lock.json"; DestDir: "{app}\runtime\server"; Flags: ignoreversion

; Bootstrap script (runs post-install to download Node.js + npm dependencies)
Source: "bootstrap.ps1"; DestDir: "{app}"; Flags: ignoreversion
; Also extracted to a temp folder so PrepareToInstall can run its -StopOnly mode
; before {app} has been updated
Source: "bootstrap.ps1"; Flags: dontcopy

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
; Launch Beacon after install. Runs regardless of bootstrap's outcome --
; if bootstrap failed, the app itself now detects the missing runtime and
; shows an in-app error (see serverLauncher.ts / App.tsx setupError state)
; rather than silently doing nothing, so this is a safe default either way.
Filename: "{app}\{#MyAppExeName}"; Description: "Launch Beacon"; Flags: postinstall nowait skipifsilent; WorkingDir: "{app}"

[UninstallRun]
; Kill Beacon if running before uninstall
Filename: "taskkill.exe"; Parameters: "/f /im {#MyAppExeName}"; Flags: runhidden skipifdoesntexist; RunOnceId: "KillBeacon"
; ...and its Node backend / cloudflared, which would otherwise keep files locked and block removal
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\bootstrap.ps1"" -StopOnly -BeaconDir ""{app}"""; Flags: runhidden skipifdoesntexist; RunOnceId: "StopBackend"

[UninstallDelete]
Type: files; Name: "{app}\bootstrap.log"
Type: filesandordirs; Name: "{app}\runtime\node"
Type: filesandordirs; Name: "{app}\runtime\server\node_modules"
Type: dirifempty; Name: "{app}\runtime\server"
Type: dirifempty; Name: "{app}\runtime"

[Code]
function InitializeSetup: Boolean;
begin
  Result := True;
end;

function BootstrapParams(const Extra: String): String;
begin
  Result := '-NoProfile -ExecutionPolicy Bypass -File "' +
    ExpandConstant('{app}\bootstrap.ps1') + '" -BeaconDir "' +
    ExpandConstant('{app}') + '"' + Extra;
end;

// Runs before files are copied. On an update the old Beacon may still be
// running -- its window, and the Node backend or cloudflared it started, even
// after its window was closed -- and any of them keeps files locked (a loaded
// better_sqlite3.node can't be deleted). Stop them all first, using the
// bootstrap script's -StopOnly mode (it can see processes started elevated).
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  Result := '';
  ExtractTemporaryFile('bootstrap.ps1');
  Exec('powershell.exe',
    '-NoProfile -ExecutionPolicy Bypass -File "' +
    ExpandConstant('{tmp}\bootstrap.ps1') + '" -StopOnly -BeaconDir "' +
    ExpandConstant('{app}') + '"',
    '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
  LogPath: String;
begin
  if CurStep = ssPostInstall then
  begin
    LogPath := ExpandConstant('{app}\bootstrap.log');

    // 1) Silent check. On a typical update Node.js, the server's
    //    dependencies and cloudflared from the previous version are all
    //    still valid, so there is nothing to download and no PowerShell
    //    window needs to open at all. (A visible window that opened,
    //    printed "already installed" and vanished looked like the installer
    //    "did nothing".)
    WizardForm.StatusLabel.Caption := 'Checking Beacon''s runtime...';
    if Exec('powershell.exe', BootstrapParams(' -CheckOnly'), '', SW_HIDE,
       ewWaitUntilTerminated, ResultCode) and (ResultCode = 0) then
      Exit;

    // 2) Something is missing or out of date (first install, or an update
    //    that changed Node / the server's dependencies): run the real
    //    setup in a visible window so download progress is honest. It
    //    only does the parts that are actually needed and logs to
    //    bootstrap.log.
    WizardForm.StatusLabel.Caption := 'Setting up Beacon''s runtime...';
    if not Exec('powershell.exe', BootstrapParams(''), '', SW_SHOW,
       ewWaitUntilTerminated, ResultCode) then
    begin
      MsgBox(
        'Could not launch the runtime setup script. Beacon will install, ' +
        'but won''t work until you run bootstrap.ps1 manually from:' + #13#10 +
        ExpandConstant('{app}'),
        mbError, MB_OK
      );
    end
    else if ResultCode <> 0 then
    begin
      MsgBox(
        'Beacon''s runtime setup did not finish successfully (exit code ' +
        IntToStr(ResultCode) + ').' + #13#10 + #13#10 +
        'Details were saved to:' + #13#10 + LogPath + #13#10 + #13#10 +
        'If it mentions better-sqlite3, install "Desktop development with ' +
        'C++" from Visual Studio Build Tools, then run bootstrap.ps1 from:' + #13#10 +
        ExpandConstant('{app}') + #13#10 + #13#10 +
        'Beacon will still launch, and shows its own message until setup ' +
        'finishes.',
        mbError, MB_OK
      );
    end;
  end;
end;
