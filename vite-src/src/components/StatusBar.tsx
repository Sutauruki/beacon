import type { CloudflaredStatus } from "../api";
import { Lamp } from "./ui";

declare const NL_APPVERSION: string | undefined;

export default function StatusBar({
  connected,
  activeCount,
  ready,
  setup,
}: {
  connected: boolean;
  activeCount: number;
  ready: boolean;
  setup?: CloudflaredStatus | null;
}) {
  const version = typeof NL_APPVERSION !== "undefined" ? NL_APPVERSION : null;
  return (
    <footer className="flex h-6 flex-none items-center gap-4 border-t border-line bg-side px-3 text-xs text-dim">
      <span className="flex items-center gap-1.5">
        <Lamp state={!ready ? "starting" : connected ? "live" : "bad"} />
        {!ready ? "Starting…" : connected ? "Local server running" : "Reconnecting…"}
      </span>
      {ready && setup && setup.state !== "ready" && (
        <span className={setup.state === "error" ? "text-bad" : "text-lamp"}>
          {setup.state === "error"
            ? "Couldn't download the tunnel component. Retrying…"
            : `Downloading tunnel component${setup.percent != null ? ` ${setup.percent}%` : "…"}`}
        </span>
      )}
      {ready && (
        <span className="tabular">
          {activeCount === 0
            ? "No active tunnels"
            : `${activeCount} active ${activeCount === 1 ? "tunnel" : "tunnels"}`}
        </span>
      )}
      <span className="flex-1" />
      {(version || __BUILD_ID__ !== "dev") && (
        <span className="tabular text-faint" title="Version and build">
          {version ? `v${version}` : ""}
          {__BUILD_ID__ !== "dev" ? ` (${__BUILD_ID__})` : ""}
        </span>
      )}
    </footer>
  );
}
