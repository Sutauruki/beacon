import { createWriteStream, mkdirSync, renameSync, statSync } from "fs";
import { homedir, tmpdir } from "os";
import { join } from "path";

// The backend runs hidden, so when something goes wrong there is nowhere to
// look. Besides stdout (which the app captures for its start-up error
// message), keep a log file in the per-user data folder:
//   Windows: %LOCALAPPDATA%\Beacon\logs\server.log
//   Linux:   ~/.local/share/beacon/logs/server.log
function logDir(): string {
  if (process.platform === "win32") {
    return join(process.env.LOCALAPPDATA || tmpdir(), "Beacon", "logs");
  }
  return join(
    process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
    "beacon",
    "logs",
  );
}

export function logFilePath(): string {
  return join(logDir(), "server.log");
}

/** A stream that writes every log line to stdout AND the log file. Never
 *  throws: a logging problem must not stop the server from starting. */
export function createLogStream(): { write: (line: string) => void } {
  let file: ReturnType<typeof createWriteStream> | null = null;
  try {
    mkdirSync(logDir(), { recursive: true });
    const path = logFilePath();
    try {
      // Keep it small: one previous run's log, then start fresh.
      if (statSync(path).size > 1_000_000) renameSync(path, join(logDir(), "server.old.log"));
    } catch {
      // no log yet
    }
    file = createWriteStream(path, { flags: "a" });
    file.on("error", () => {
      file = null; // stop trying; stdout still works
    });
  } catch {
    file = null;
  }
  return {
    write(line: string) {
      process.stdout.write(line);
      file?.write(line);
    },
  };
}
