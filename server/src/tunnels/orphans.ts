import { execFileSync } from "child_process";
import { readFileSync } from "fs";

// If the server is ever killed hard (Task Manager, crash, power loss) it
// can't stop the cloudflared processes it started, and on Windows children
// don't die with their parent. Each tunnel's cloudflared PID is stored in the
// database, so the next start can find and stop those leftovers.

/** True only if `pid` is currently a cloudflared process (PIDs get reused,
 *  so never kill on the number alone). */
function isCloudflared(pid: number): boolean {
  try {
    if (process.platform === "win32") {
      const out = execFileSync(
        "tasklist",
        ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
        { encoding: "utf8", windowsHide: true, timeout: 5000 },
      );
      return out.toLowerCase().includes("cloudflared");
    }
    return readFileSync(`/proc/${pid}/comm`, "utf8").trim().startsWith("cloudflared");
  } catch {
    return false; // not running, or we can't tell -- leave it alone
  }
}

/** Stops any of the given PIDs that are still a running cloudflared.
 *  Returns how many were stopped. */
export function reapOrphanedCloudflared(pids: number[]): number {
  let stopped = 0;
  for (const pid of pids) {
    if (!Number.isInteger(pid) || pid <= 0 || !isCloudflared(pid)) continue;
    try {
      process.kill(pid);
      stopped++;
    } catch {
      // already gone, or not ours to kill
    }
  }
  return stopped;
}

/** True if a process with this PID exists (EPERM still means "exists"). */
export function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}
