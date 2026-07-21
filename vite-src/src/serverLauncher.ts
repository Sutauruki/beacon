import * as Neutralino from "@neutralinojs/lib";

// Uses the same Neutralino.os.spawnProcess mechanism proven in the earlier
// process-management spike — just pointed at the Fastify server instead of
// cloudflared. Runs the compiled dist/index.js (not tsx) so this works
// without assuming dev tooling is present at runtime.

let serverProcessId: number | null = null;

export async function startServer(): Promise<void> {
  try {
    // Path is relative to Neutralino's own process working directory.
    // `neu run` launches with --path=. from the project root, so this
    // resolves as root/server/dist/index.js — no "../" needed, since
    // Neutralino isn't running from inside vite-src.
    const result = await Neutralino.os.spawnProcess(
      "node server/dist/index.js",
    );
    serverProcessId = result.id;
    console.log(
      "Beacon server spawned, process id:",
      result.id,
      "pid:",
      result.pid,
    );
  } catch (err) {
    console.error("Failed to spawn Beacon server:", err);
  }
}

export async function stopServer(): Promise<void> {
  if (serverProcessId === null) return;
  try {
    await Neutralino.os.updateSpawnedProcess(serverProcessId, "exit");
  } catch (err) {
    // Process may have already exited on its own — not worth surfacing
    console.error("Error stopping Beacon server:", err);
  }
  serverProcessId = null;
}
