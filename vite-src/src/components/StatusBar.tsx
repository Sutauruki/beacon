import type { CloudflaredStatus } from "../api";
import type { ReleaseInfo } from "../lib/update";
import { Lamp } from "./ui";

declare const NL_APPVERSION: string | undefined;

export default function StatusBar({
  connected,
  activeCount,
  ready,
  setup,
  updateAvailable,
  onOpenAbout,
}: {
  connected: boolean;
  activeCount: number;
  ready: boolean;
  setup?: CloudflaredStatus | null;
  /** newer release the user hasn't skipped */
  updateAvailable?: ReleaseInfo | null;
  onOpenAbout?: () => void;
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
      {updateAvailable && (
        <button
          onClick={onOpenAbout}
          className="rounded px-1.5 text-lamp transition-colors hover:bg-hover"
          title="A newer version of Beacon is available"
        >
          Update available: v{updateAvailable.version}
        </button>
      )}
      <button
        onClick={onOpenAbout}
        disabled={!onOpenAbout}
        className="tabular rounded px-1.5 text-faint transition-colors enabled:hover:bg-hover enabled:hover:text-dim"
        title="About Beacon and updates"
      >
        {version ? `v${version}` : "About"}
        {__BUILD_ID__ !== "dev" ? ` (${__BUILD_ID__})` : ""}
      </button>
    </footer>
  );
}
