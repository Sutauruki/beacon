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
  #define MyAppVersion "1.1.0"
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

// Splits "a|b|c" and returns the N-th (0-based) piece.
function Field(const S: String; N: Integer): String;
var
  I, Start, Cur: Integer;
begin
  Result := '';
  Start := 1;
  Cur := 0;
  for I := 1 to Length(S) do
  begin
    if S[I] = '|' then
    begin
      if Cur = N then
      begin
        Result := Copy(S, Start, I - Start);
        Exit;
      end;
      Cur := Cur + 1;
      Start := I + 1;
    end;
  end;
  if Cur = N then
    Result := Copy(S, Start, Length(S) - Start + 1);
end;

// Moving dots so the installer visibly stays alive during steps that have
// no percentage (unpacking Node, installing the server's packages).
function AnimatedDots: String;
var
  Tick: Cardinal;
  N: Integer;
begin
  Tick := GetTickCount;
  N := (Tick div 300) mod 6;
  Result := Copy('..........', 1, 4 + N);
end;

// Runs bootstrap.ps1 completely hidden and shows its progress in the
// installer window itself:
//   Downloading Node.js ....... 45%
//   Node.js .......... Done
// bootstrap.ps1 reports through a small text file that is read here while it
// works (see -ProgressFile in bootstrap.ps1).
function RunSetupWithProgress(var ErrorText: String): Boolean;
var
  ProgressFile, Line, Tag, StepText, DoneText, Caption: String;
  Lines: TArrayOfString;
  I, Seen, StepPct, ExitCode: Integer;
  StartTick: Cardinal;
  Ended, GotAny: Boolean;
  ResultCode: Integer;
begin
  Result := False;
  ErrorText := '';
  ProgressFile := ExpandConstant('{tmp}\beacon-progress.txt');
  DeleteFile(ProgressFile);

  if not Exec('powershell.exe',
       BootstrapParams(' -NonInteractive -ProgressFile "' + ProgressFile + '"'),
       '', SW_HIDE, ewNoWait, ResultCode) then
  begin
    ErrorText := 'Could not start PowerShell.';
    Exit;
  end;

  WizardForm.ProgressGauge.Min := 0;
  WizardForm.ProgressGauge.Max := 100;
  WizardForm.ProgressGauge.Position := 0;

  StartTick := GetTickCount;
  Seen := 0;
  StepText := 'Preparing';
  StepPct := -1;
  DoneText := '';
  Ended := False;
  GotAny := False;
  ExitCode := 1;

  while not Ended do
  begin
    Sleep(150);

    if FileExists(ProgressFile) then
    begin
      try
        if LoadStringsFromFile(ProgressFile, Lines) then
        begin
          for I := Seen to GetArrayLength(Lines) - 1 do
          begin
            Line := Lines[I];
            Tag := Field(Line, 0);
            if Tag = 'P' then
            begin
              GotAny := True;
              WizardForm.ProgressGauge.Position := StrToIntDef(Field(Line, 1), 0);
              StepPct := StrToIntDef(Field(Line, 2), -1);
              StepText := Field(Line, 3);
            end
            else if Tag = 'D' then
            begin
              GotAny := True;
              DoneText := Field(Line, 1);
            end
            else if Tag = 'E' then
            begin
              GotAny := True;
              Ended := True;
              ExitCode := StrToIntDef(Field(Line, 1), 1);
              ErrorText := Field(Line, 2);
            end;
          end;
          Seen := GetArrayLength(Lines);
        end;
      except
        // The file was being written at that instant -- read it next time.
        Line := '';
      end;
    end;

    Caption := StepText + ' ' + AnimatedDots;
    if StepPct >= 0 then
      Caption := Caption + ' ' + IntToStr(StepPct) + '%';
    WizardForm.StatusLabel.Caption := Caption;
    if DoneText <> '' then
      WizardForm.FilenameLabel.Caption := DoneText + ' .......... Done';
    Application.ProcessMessages;

    // PowerShell never reported anything: it did not start, or crashed early.
    if (not GotAny) and ((GetTickCount - StartTick) > 90000) then
    begin
      ErrorText := 'The setup script did not start.';
      Exit;
    end;
    // Safety net so the installer can never hang forever.
    if (GetTickCount - StartTick) > 1800000 then
    begin
      ErrorText := 'The setup took too long and was stopped.';
      Exit;
    end;
  end;

  Result := (ExitCode = 0);
  if Result then
  begin
    WizardForm.ProgressGauge.Position := 100;
    WizardForm.StatusLabel.Caption := 'Setup complete';
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
  ErrorText: String;
begin
  if CurStep = ssPostInstall then
  begin
    // 1) Silent check. On a typical update Node.js, the server's
    //    dependencies and cloudflared from the previous version are all
    //    still valid, so there is nothing to do.
    WizardForm.StatusLabel.Caption := 'Checking Beacon''s runtime...';
    if Exec('powershell.exe', BootstrapParams(' -CheckOnly'), '', SW_HIDE,
       ewWaitUntilTerminated, ResultCode) and (ResultCode = 0) then
      Exit;

    // 2) Something is missing or out of date: do just that part, with no
    //    console window, showing progress inside this window.
    if not RunSetupWithProgress(ErrorText) then
    begin
      MsgBox(
        'Beacon''s runtime setup did not finish successfully.' + #13#10 + #13#10 +
        ErrorText + #13#10 + #13#10 +
        'Details were saved to:' + #13#10 +
        ExpandConstant('{app}\bootstrap.log') + #13#10 + #13#10 +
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
