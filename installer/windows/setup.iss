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

[UninstallDelete]
Type: filesandordirs; Name: "{app}\runtime\node"
Type: filesandordirs; Name: "{app}\runtime\server\node_modules"
Type: dirifempty; Name: "{app}\runtime\server"
Type: dirifempty; Name: "{app}\runtime"

[Code]
function InitializeSetup: Boolean;
begin
  Result := True;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
  Params: String;
begin
  if CurStep = ssPostInstall then
  begin
    // Run bootstrap.ps1 here (rather than a declarative [Run] entry) so we
    // can actually check whether it succeeded. The old [Run] version just
    // executed it and moved on regardless of exit code -- a failed
    // bootstrap (no internet, AV quarantine, better-sqlite3 needing VS
    // Build Tools) would silently produce a "successful" install with a
    // broken app underneath. The PowerShell window stays visible
    // (SW_SHOW) so download progress is honest and transparent either way.
    Params := '-NoProfile -ExecutionPolicy Bypass -File "' +
      ExpandConstant('{app}\bootstrap.ps1') + '" -BeaconDir "' +
      ExpandConstant('{app}') + '"';

    if not Exec('powershell.exe', Params, '', SW_SHOW, ewWaitUntilTerminated, ResultCode) then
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
        'This usually means better-sqlite3 needs a C++ compiler -- install ' +
        '"Desktop development with C++" from Visual Studio Build Tools, ' +
        'then run bootstrap.ps1 manually from:' + #13#10 +
        ExpandConstant('{app}') + #13#10 + #13#10 +
        'Beacon will still launch, but tunnels won''t work until setup ' +
        'finishes -- the app will show its own error message explaining this.',
        mbError, MB_OK
      );
    end;
  end;
end;