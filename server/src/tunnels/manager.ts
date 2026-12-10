import { spawn, ChildProcess } from "child_process";
import { getCloudflaredPath } from "../cloudflared/installer";

type TunnelStatus = "starting" | "live" | "stopped" | "down";

interface ManagedTunnel {
  id: string;
  port: number;
  process: ChildProcess;
  status: TunnelStatus;
  publicUrl: string | null;
  intentionalStop: boolean;
}

// cloudflared prints its assigned quick-tunnel URL to stderr, buried in log
// output, e.g.:
// "2026-07-17T10:00:00Z INF | Your quick Tunnel has been created! Visit it at (it may take some time to be reachable): https://random-words-here.trycloudflare.com"
const TUNNEL_URL_REGEX =
  /https:\/\/(?!api\.|dash\.|www\.)[a-zA-Z0-9-]+\.trycloudflare\.com/;

// The specific line cloudflared prints when it can't reach Cloudflare's API —
// almost always means no internet connection or DNS is unreachable.
const NETWORK_FAILURE_REGEX = /failed to request quick Tunnel/i;

const tunnels = new Map<string, ManagedTunnel>();

export function startTunnel(
  id: string,
  port: number,
  onUrlReady: (url: string) => void,
  onExit: (code: number | null, status: TunnelStatus) => void,
  onError?: (message: string) => void,
): void {
  const proc = spawn(getCloudflaredPath(), [
    "tunnel",
    "--url",
    `http://localhost:${port}`,
  ]);

  const tunnel: ManagedTunnel = {
    id,
    port,
    process: proc,
    status: "starting",
    publicUrl: null,
    intentionalStop: false,
  };
  tunnels.set(id, tunnel);

  let hasReportedError = false;

  // cloudflared logs almost everything to stderr, including the URL
  proc.stderr.on("data", (chunk: Buffer) => {
    const line = chunk.toString();

    if (!hasReportedError && NETWORK_FAILURE_REGEX.test(line)) {
      hasReportedError = true;
      onError?.(
        "You appear to be offline — check your internet connection and try again.",
      );
      return;
    }

    if (!tunnel.publicUrl) {
      const match = line.match(TUNNEL_URL_REGEX);
      if (match) {
        tunnel.publicUrl = match[0];
        tunnel.status = "live";
        onUrlReady(match[0]);
      }
    }
  });

  // rarely used by cloudflared, but wire it up in case
  proc.stdout.on("data", (chunk: Buffer) => {
    console.log(`[cloudflared:${id}] ${chunk.toString().trim()}`);
  });

  // 'exit' and 'error' can both fire (or only 'error', if the binary never
  // spawned) -- make sure the caller's onExit cleanup runs exactly once.
  let finished = false;
  const finish = (code: number | null) => {
    if (finished) return;
    finished = true;
    tunnel.status = tunnel.intentionalStop ? "stopped" : "down";
    tunnels.delete(id);
    onExit(code, tunnel.status);
  };

  proc.on("exit", (code) => finish(code));

  proc.on("error", (err) => {
    // Spawn failure (missing/non-executable binary, EACCES...): Node never
    // emits 'exit' in that case, so without finishing here the tunnel stayed
    // "starting" forever and its proxy stayed bound.
    console.error(`[cloudflared:${id}] failed to start:`, err.message);
    onError?.(`Couldn't start cloudflared: ${err.message}`);
    finish(null);
  });
}

export function stopTunnel(id: string): boolean {
  const tunnel = tunnels.get(id);
  if (!tunnel) return false;

  tunnel.intentionalStop = true;
  tunnel.process.kill(); // SIGTERM on POSIX, forceful TerminateProcess on Windows — either way, exit code is unreliable, hence the flag
  return true;
}

export function getTunnel(id: string): ManagedTunnel | undefined {
  return tunnels.get(id);
}

export function listTunnels(): ManagedTunnel[] {
  return Array.from(tunnels.values());
}
