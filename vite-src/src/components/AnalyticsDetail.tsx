import { useEffect, useState } from "react";
import {
  fetchTunnel,
  fetchTunnelLogs,
  stopTunnel,
  type Tunnel,
  type TrafficLog,
} from "../api";
import { useTunnelSocket } from "../useTunnelSocket";

interface Props {
  tunnelId: string;
  onBack: () => void;
}

export default function AnalyticsDetail({ tunnelId, onBack }: Props) {
  const [tunnel, setTunnel] = useState<Tunnel | null>(null);
  const [logs, setLogs] = useState<TrafficLog[]>([]);
  const [secondsAgo, setSecondsAgo] = useState(0);

  async function refresh() {
    try {
      const [t, l] = await Promise.all([
        fetchTunnel(tunnelId),
        fetchTunnelLogs(tunnelId, 100),
      ]);
      setTunnel(t);
      setLogs(l);
      setSecondsAgo(0);
    } catch (err) {
      console.error(err);
    }
  }

  useEffect(() => {
    refresh();
    const poll = setInterval(refresh, 15000); // fallback only — WS handles live updates
    const tick = setInterval(() => setSecondsAgo((s) => s + 1), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [tunnelId]);

  useTunnelSocket({
    onTunnel: (t) => {
      if (t.id === tunnelId) setTunnel(t);
    },
    onLog: (id, log) => {
      if (id === tunnelId) {
        setLogs((prev) => [log, ...prev].slice(0, 100));
        setSecondsAgo(0);
      }
    },
  });

  async function handleStop() {
    try {
      await stopTunnel(tunnelId);
      onBack();
    } catch (err) {
      console.error(err);
    }
  }

  if (!tunnel) {
    return (
      <div className="p-lg text-on-surface-variant font-body-sm">
        Loading...
      </div>
    );
  }

  // ── Derived metrics from real logs ──
  const now = Date.now();
  const lastMinuteLogs = logs.filter(
    (l) => now - new Date(l.timestamp).getTime() < 60000,
  );
  const requestsPerSec = (lastMinuteLogs.length / 60).toFixed(1);

  const avgResponseTime =
    logs.length > 0
      ? (
          logs.reduce((sum, l) => sum + l.responseTimeMs, 0) / logs.length
        ).toFixed(1)
      : "0.0";

  const statusCounts = { s2xx: 0, s3xx: 0, s4xx: 0, s5xx: 0 };
  logs.forEach((l) => {
    if (l.statusCode < 300) statusCounts.s2xx++;
    else if (l.statusCode < 400) statusCounts.s3xx++;
    else if (l.statusCode < 500) statusCounts.s4xx++;
    else statusCounts.s5xx++;
  });
  const total = logs.length || 1;
  const pct = (n: number) => ((n / total) * 100).toFixed(1);

  const routeCounts = new Map<string, number>();
  logs.forEach((l) =>
    routeCounts.set(l.path, (routeCounts.get(l.path) ?? 0) + 1),
  );
  const topRoutes = Array.from(routeCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);

  const countryCounts = new Map<string, number>();
  logs.forEach((l) => {
    if (l.visitorCountry)
      countryCounts.set(
        l.visitorCountry,
        (countryCounts.get(l.visitorCountry) ?? 0) + 1,
      );
  });
  const topOrigins = Array.from(countryCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);

  // Response time histogram — last 8 logs, oldest to newest
  const histogramLogs = logs.slice(0, 8).reverse();
  const maxResponseTime = Math.max(
    ...histogramLogs.map((l) => l.responseTimeMs),
    1,
  );

  return (
    <div className="flex flex-col min-h-[calc(100vh-56px)]">
      {/* Header */}
      <header className="bg-surface/40 border-b border-outline-variant px-lg py-md">
        <div className="max-w-container-max mx-auto flex items-center justify-between flex-wrap gap-md">
          <div className="flex items-center gap-md">
            <button
              onClick={onBack}
              className="text-on-surface-variant hover:text-on-surface transition-colors font-mono-label text-mono-label"
            >
              ← Tunnels
            </button>
            <div>
              <div className="flex items-center gap-sm">
                <h2 className="font-display text-headline-sm font-bold text-on-surface">
                  {tunnel.name}
                </h2>
                {tunnel.status === "live" && (
                  <span className="flex items-center gap-xs px-sm py-0.5 bg-emerald-500/10 text-emerald-400 rounded-full border border-emerald-500/20 text-[10px] font-bold uppercase tracking-wider">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Live
                  </span>
                )}
              </div>
              <p className="font-mono-label text-[11px] text-primary/70">
                {tunnel.publicUrl ?? "Connecting..."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-md">
            <span className="text-on-surface-variant text-[11px] font-mono-label">
              Last updated:{" "}
              <span className="text-on-surface font-mono-data">
                {secondsAgo}s ago
              </span>
            </span>
            <button
              onClick={handleStop}
              className="px-md py-1.5 bg-error-container/20 border border-error/30 text-error font-headline-sm rounded hover:bg-error-container/30 transition-colors"
            >
              Stop Tunnel
            </button>
          </div>
        </div>
      </header>

      {/* Grid Content */}
      <div className="max-w-container-max mx-auto w-full p-lg grid grid-cols-12 gap-md">
        {/* Requests / sec */}
        <section className="col-span-12 lg:col-span-8 bg-surface-container-low thin-border border rounded-xl p-md flex flex-col gap-md">
          <div className="flex justify-between items-start">
            <div>
              <h3 className="font-mono-label text-on-surface-variant text-[11px] uppercase tracking-widest">
                Requests / sec
              </h3>
              <p className="font-display text-display font-bold text-primary mt-xs">
                {requestsPerSec}
                <span className="text-body-sm font-normal text-on-surface-variant">
                  {" "}
                  req/s
                </span>
              </p>
            </div>
          </div>
          <div className="h-32 w-full mt-auto flex items-end gap-1">
            {logs
              .slice(0, 20)
              .reverse()
              .map((l) => (
                <div
                  key={l.id}
                  className="flex-1 bg-primary/30 hover:bg-primary/50 rounded-t-sm transition-colors"
                  style={{
                    height: `${Math.min(100, (l.responseTimeMs / (maxResponseTime || 1)) * 100)}%`,
                  }}
                  title={`${l.method} ${l.path} — ${l.statusCode}`}
                />
              ))}
            {logs.length === 0 && (
              <p className="text-on-surface-variant font-body-sm w-full text-center pb-md">
                No traffic yet
              </p>
            )}
          </div>
        </section>

        {/* Response Time */}
        <section className="col-span-12 lg:col-span-4 bg-surface-container-low thin-border border rounded-xl p-md flex flex-col">
          <div className="mb-md">
            <h3 className="font-mono-label text-on-surface-variant text-[11px] uppercase tracking-widest">
              Avg Response Time
            </h3>
            <p className="font-display text-display font-bold text-on-surface mt-xs">
              {avgResponseTime}
              <span className="text-body-sm font-normal text-on-surface-variant">
                ms
              </span>
            </p>
          </div>
          <div className="flex-1 flex items-end gap-1 pb-2">
            {histogramLogs.map((l) => (
              <div
                key={l.id}
                className="flex-1 bg-primary/60 rounded-t-sm"
                style={{
                  height: `${Math.max(5, (l.responseTimeMs / maxResponseTime) * 100)}%`,
                }}
              />
            ))}
          </div>
        </section>

        {/* Status Codes */}
        <section className="col-span-12 md:col-span-4 bg-surface-container-low thin-border border rounded-xl p-md flex flex-col gap-md">
          <h3 className="font-mono-label text-on-surface-variant text-[11px] uppercase tracking-widest">
            Status Distribution
          </h3>
          <div className="flex flex-col gap-md">
            <StatusBar
              label="2xx Success"
              pct={pct(statusCounts.s2xx)}
              color="bg-emerald-500"
            />
            <StatusBar
              label="3xx Redirect"
              pct={pct(statusCounts.s3xx)}
              color="bg-primary"
            />
            <StatusBar
              label="4xx Client Error"
              pct={pct(statusCounts.s4xx)}
              color="bg-error"
            />
            <StatusBar
              label="5xx Server Error"
              pct={pct(statusCounts.s5xx)}
              color="bg-tertiary"
            />
          </div>
        </section>

        {/* Top Origins */}
        <section className="col-span-12 md:col-span-4 bg-surface-container-low thin-border border rounded-xl p-md flex flex-col">
          <h3 className="font-mono-label text-on-surface-variant text-[11px] uppercase tracking-widest mb-md">
            Top Origins
          </h3>
          {topOrigins.length === 0 ? (
            <p className="text-on-surface-variant font-body-sm">
              No visitor geo data yet
            </p>
          ) : (
            <div className="space-y-sm">
              {topOrigins.map(([country, count]) => (
                <div
                  key={country}
                  className="flex items-center justify-between py-2 border-b border-outline-variant/30"
                >
                  <span className="font-body-md text-on-surface">
                    {country}
                  </span>
                  <span className="font-mono-data text-primary">{count}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Top Routes */}
        <section className="col-span-12 md:col-span-4 bg-surface-container-low thin-border border rounded-xl p-md flex flex-col">
          <h3 className="font-mono-label text-on-surface-variant text-[11px] uppercase tracking-widest mb-md">
            Top Routes
          </h3>
          {topRoutes.length === 0 ? (
            <p className="text-on-surface-variant font-body-sm">
              No requests yet
            </p>
          ) : (
            <div className="space-y-sm">
              {topRoutes.map(([path, count]) => (
                <div
                  key={path}
                  className="flex items-center justify-between py-2 border-b border-outline-variant/30"
                >
                  <span className="font-mono-data text-on-surface truncate pr-4">
                    {path}
                  </span>
                  <span className="font-mono-data text-primary shrink-0">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Live Event Stream */}
        <section className="col-span-12 bg-surface-container-low thin-border border rounded-xl overflow-hidden mb-lg md:mb-0">
          <div className="p-md border-b border-outline-variant bg-surface-container">
            <h3 className="font-mono-label text-on-surface-variant text-[11px] uppercase tracking-widest">
              Live Event Stream
            </h3>
          </div>
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left font-mono-data text-[12px]">
              <thead>
                <tr className="text-outline border-b border-outline-variant/30 sticky top-0 bg-surface-container-low">
                  <th className="px-md py-3 font-medium">TIMESTAMP</th>
                  <th className="px-md py-3 font-medium">METHOD</th>
                  <th className="px-md py-3 font-medium">ROUTE</th>
                  <th className="px-md py-3 font-medium">STATUS</th>
                  <th className="px-md py-3 font-medium">LATENCY</th>
                  <th className="px-md py-3 font-medium text-right">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/10">
                {logs.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-md py-lg text-center text-on-surface-variant"
                    >
                      Waiting for traffic...
                    </td>
                  </tr>
                )}
                {logs.map((l) => (
                  <tr
                    key={l.id}
                    className="hover:bg-surface-container-highest/50 transition-colors"
                  >
                    <td className="px-md py-3 text-on-surface-variant">
                      {new Date(l.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="px-md py-3">
                      <span
                        className={
                          l.statusCode >= 400 ? "text-error" : "text-primary"
                        }
                      >
                        {l.method}
                      </span>
                    </td>
                    <td className="px-md py-3">{l.path}</td>
                    <td
                      className={`px-md py-3 ${l.statusCode >= 400 ? "text-error" : "text-emerald-400"}`}
                    >
                      {l.statusCode}
                    </td>
                    <td className="px-md py-3">{l.responseTimeMs}ms</td>
                    <td className="px-md py-3 text-right text-outline">
                      {l.visitorIp ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

function StatusBar({
  label,
  pct,
  color,
}: {
  label: string;
  pct: string;
  color: string;
}) {
  return (
    <div className="space-y-sm">
      <div className="flex justify-between text-mono-data text-[11px]">
        <span className="text-on-surface">{label}</span>
        <span className="text-on-surface">{pct}%</span>
      </div>
      <div className="w-full bg-surface-container-highest h-1 rounded-full overflow-hidden">
        <div className={`${color} h-full`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
