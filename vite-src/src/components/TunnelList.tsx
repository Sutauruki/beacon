import { useEffect, useState } from "react";
import { fetchTunnels, createTunnel, stopTunnel, type Tunnel } from "../api";
import { useTunnelSocket } from "../useTunnelSocket";

export default function TunnelList({
  onSelectTunnel,
  onViewHistory,
}: {
  onSelectTunnel: (id: string) => void;
  onViewHistory: () => void;
}) {
  const [tunnels, setTunnels] = useState<Tunnel[]>([]);
  const [port, setPort] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isNudging, setIsNudging] = useState(false);
  const [invalidAttempts, setInvalidAttempts] = useState(0);

  async function refresh() {
    try {
      const data = await fetchTunnels();
      setTunnels(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    // Fallback poll — WS handles instant updates, this just catches anything
    // missed during a reconnect gap
    const interval = setInterval(refresh, 15000);
    return () => clearInterval(interval);
  }, []);

  useTunnelSocket({
    onTunnel: (tunnel) => {
      setTunnels((prev) => {
        const exists = prev.some((t) => t.id === tunnel.id);
        return exists
          ? prev.map((t) => (t.id === tunnel.id ? tunnel : t))
          : [...prev, tunnel];
      });
      setLoading(false);
    },
  });

  async function handleExpose() {
    const portNum = parseInt(port, 10);
    if (!portNum || portNum < 1 || portNum > 65535) {
      setIsNudging(true);
      setInvalidAttempts((n) => n + 1);
      setTimeout(() => setIsNudging(false), 400);
      return;
    }

    setSubmitting(true);
    try {
      await createTunnel(portNum);
      setPort("");
      setInvalidAttempts(0);
      await refresh();
    } catch (err) {
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStop(id: string) {
    try {
      await stopTunnel(id);
      await refresh();
    } catch (err) {
      console.error(err);
    }
  }

  function handleCopy(id: string, url: string) {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(
      () => setCopiedId((current) => (current === id ? null : current)),
      2000,
    );
  }

  const activeTunnels = tunnels.filter(
    (t) => t.status === "live" || t.status === "starting",
  );
  const isEmpty = !loading && activeTunnels.length === 0;

  // ── Empty state ──
  if (isEmpty) {
    return (
      <div className="w-full min-h-[calc(100vh-56px)] flex flex-col items-center justify-center gap-md">
        <div
          className={`border rounded flex items-center bg-surface-container overflow-hidden ${
            isNudging
              ? "nudge border-error"
              : "border-primary focus-within:border-primary"
          }`}
        >
          <span className="pl-md text-outline font-mono-data">#</span>
          <input
            className="bg-transparent px-sm py-sm text-on-surface font-mono-data outline-none w-64"
            placeholder="Local Port Number"
            value={port}
            onChange={(e) => setPort(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleExpose()}
          />
          <button
            className="bg-primary-container text-on-primary-container px-lg py-sm font-headline-sm hover:brightness-110 active:scale-95 transition-all disabled:opacity-50"
            onClick={handleExpose}
            disabled={submitting}
          >
            {submitting ? "Exposing..." : "Expose"}
          </button>
        </div>
        <p className="font-body-sm text-on-surface-variant">
          Enter a port (e.g., 3000) to create a tunnel.
        </p>
        {invalidAttempts >= 3 && (
          <p className="font-body-sm text-tertiary">
            Ports are usually 4-5 digits, like 3000, 5173, or 8080 — check what
            your local server printed on startup.
          </p>
        )}
        <button
          onClick={onViewHistory}
          className="font-mono-label text-[11px] text-on-surface-variant hover:text-primary transition-colors mt-md"
        >
          View past tunnels →
        </button>
      </div>
    );
  }

  // ── Active state (single or multiple) ──
  return (
    <main className="flex-1 p-lg">
      <div className="max-w-container-max mx-auto space-y-lg">
        {/* Start New Tunnel */}
        <section className="bg-surface-container border border-outline-variant rounded-xl overflow-hidden">
          <div className="px-md py-sm border-b border-outline-variant bg-surface-container-low">
            <h2 className="font-headline-sm text-on-surface text-sm uppercase tracking-wider">
              Start New Tunnel
            </h2>
          </div>
          <div className="p-md flex flex-col md:flex-row gap-md items-end">
            <div className="flex-1 space-y-xs w-full">
              <label className="font-mono-label text-outline block">
                Local Port
              </label>
              <input
                className={`w-full bg-[#050505] border text-on-surface font-mono-data rounded px-sm py-sm outline-none transition-colors ${
                  isNudging
                    ? "nudge border-error"
                    : "border-outline-variant focus:border-primary"
                }`}
                placeholder="3000"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleExpose()}
              />
              {invalidAttempts >= 3 && (
                <p className="font-body-sm text-tertiary">
                  Ports are usually 4-5 digits, like 3000, 5173, or 8080.
                </p>
              )}
            </div>
            <button
              className="bg-primary-container text-on-primary-container h-[38px] px-lg rounded font-headline-sm hover:brightness-110 active:scale-95 transition-all w-full md:w-auto disabled:opacity-50"
              onClick={handleExpose}
              disabled={submitting}
            >
              {submitting ? "Exposing..." : "Expose"}
            </button>
          </div>
        </section>

        {/* Active Tunnels */}
        <section>
          <div className="flex items-center justify-between mb-sm px-xs">
            <h3 className="font-headline-sm text-on-surface">Active Tunnels</h3>
            <div className="flex items-center gap-md">
              <button
                onClick={onViewHistory}
                className="font-mono-label text-[11px] text-on-surface-variant hover:text-primary transition-colors"
              >
                Past Tunnels →
              </button>
              <span className="font-mono-label text-primary bg-primary/10 px-xs rounded">
                {activeTunnels.length} Active
              </span>
            </div>
          </div>
          <div className="border border-outline-variant rounded-xl bg-surface-container overflow-hidden divide-y divide-outline-variant">
            {activeTunnels.map((tunnel) => (
              <div
                key={tunnel.id}
                className="flex flex-col md:flex-row items-center gap-md p-md hover:bg-surface-container-high transition-colors cursor-pointer"
                onClick={() => onSelectTunnel(tunnel.id)}
              >
                {/* Status & Name */}
                <div className="flex items-center gap-md w-full md:w-auto md:min-w-[180px]">
                  <div
                    className={`w-2.5 h-2.5 rounded-full ${
                      tunnel.status === "live"
                        ? "bg-green-500 status-pulse shadow-[0_0_8px_rgba(34,197,94,0.6)]"
                        : "bg-yellow-500"
                    }`}
                  />
                  <div>
                    <h4 className="font-headline-sm text-on-surface leading-tight">
                      {tunnel.name}
                    </h4>
                    <p className="font-mono-label text-outline text-[10px] uppercase">
                      localhost:{tunnel.localPort}
                    </p>
                  </div>
                </div>

                {/* URL */}
                <div className="flex-1 w-full md:w-auto">
                  <div className="bg-[#050505] border border-outline-variant rounded px-sm py-xs flex items-center justify-between">
                    <span className="font-mono-data text-primary text-sm truncate">
                      {tunnel.publicUrl ?? "Connecting..."}
                    </span>
                    {tunnel.publicUrl && (
                      <button
                        className={`ml-xs transition-colors ${
                          copiedId === tunnel.id
                            ? "text-green-500"
                            : "text-on-surface-variant hover:text-primary"
                        }`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopy(tunnel.id, tunnel.publicUrl!);
                        }}
                      >
                        {copiedId === tunnel.id ? "Copied" : "Copy"}
                      </button>
                    )}
                  </div>
                </div>

                {/* Action */}
                <div className="w-full md:w-auto md:pl-md border-t md:border-t-0 md:border-l border-outline-variant pt-md md:pt-0">
                  <button
                    className="w-full md:w-auto flex items-center justify-center gap-xs text-error border border-error/30 hover:bg-error/10 px-md py-xs rounded font-headline-sm transition-all active:scale-95"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleStop(tunnel.id);
                    }}
                  >
                    Stop
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
