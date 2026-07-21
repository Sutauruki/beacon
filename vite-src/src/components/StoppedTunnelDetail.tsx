import { useEffect, useState } from "react";
import {
  fetchTunnel,
  fetchTunnelSnapshot,
  createTunnel,
  type Tunnel,
  type TrafficLog,
} from "../api";

interface Props {
  tunnelId: string;
  onBack: () => void;
  onRestarted: (newTunnelId: string) => void;
}

export default function StoppedTunnelDetail({
  tunnelId,
  onBack,
  onRestarted,
}: Props) {
  const [tunnel, setTunnel] = useState<Tunnel | null>(null);
  const [snapshot, setSnapshot] = useState<TrafficLog[]>([]);
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    Promise.all([fetchTunnel(tunnelId), fetchTunnelSnapshot(tunnelId)])
      .then(([t, s]) => {
        setTunnel(t);
        setSnapshot(s);
      })
      .catch(console.error);
  }, [tunnelId]);

  async function handleRestart() {
    if (!tunnel) return;
    setRestarting(true);
    try {
      const newTunnel = await createTunnel(tunnel.localPort);
      onRestarted(newTunnel.id);
    } catch (err) {
      console.error(err);
      setRestarting(false);
    }
  }

  if (!tunnel) {
    return (
      <div className="p-lg text-on-surface-variant font-body-sm">
        Loading...
      </div>
    );
  }

  const totalRequests = snapshot.length;
  const avgLatency =
    snapshot.length > 0
      ? Math.round(
          snapshot.reduce((sum, l) => sum + l.responseTimeMs, 0) /
            snapshot.length,
        )
      : 0;
  const successCount = snapshot.filter((l) => l.statusCode < 400).length;
  const successRate =
    snapshot.length > 0
      ? ((successCount / snapshot.length) * 100).toFixed(1)
      : "—";
  const totalBytes = snapshot.reduce((sum, l) => sum + l.bytesTransferred, 0);
  const totalKb = (totalBytes / 1024).toFixed(0);

  return (
    <div className="flex flex-col min-h-[calc(100vh-56px)]">
      <header className="bg-surface/40 border-b border-outline-variant px-lg py-md">
        <div className="max-w-container-max mx-auto flex items-center justify-between flex-wrap gap-md">
          <div className="flex items-center gap-md">
            <button
              onClick={onBack}
              className="text-on-surface-variant hover:text-on-surface transition-colors font-mono-label text-mono-label"
            >
              ← Past Tunnels
            </button>
            <div>
              <div className="flex items-center gap-sm">
                <h2 className="font-display text-headline-sm font-bold text-on-surface">
                  {tunnel.name}
                </h2>
                <span className="px-sm py-0.5 bg-surface-container-highest text-on-surface-variant rounded-full text-[10px] font-bold uppercase tracking-wider">
                  Stopped
                </span>
              </div>
              <p className="font-mono-label text-[11px] text-on-surface-variant">
                {tunnel.stoppedAt
                  ? `Last session ended ${new Date(tunnel.stoppedAt).toLocaleString()}`
                  : ""}
              </p>
            </div>
          </div>
          <button
            onClick={handleRestart}
            disabled={restarting}
            className="px-md py-1.5 bg-primary-container text-on-primary-container font-headline-sm rounded hover:brightness-110 transition-all disabled:opacity-50"
          >
            {restarting ? "Restarting..." : "Restart Tunnel"}
          </button>
        </div>
      </header>

      <div className="max-w-container-max mx-auto w-full p-lg grid grid-cols-12 gap-md">
        {/* Summary stats */}
        <section className="col-span-6 md:col-span-3 bg-surface-container-low thin-border border rounded-xl p-md">
          <h3 className="font-mono-label text-on-surface-variant text-[11px] uppercase tracking-widest">
            Total Requests
          </h3>
          <p className="font-display text-2xl font-bold text-on-surface mt-xs">
            {totalRequests}
          </p>
        </section>
        <section className="col-span-6 md:col-span-3 bg-surface-container-low thin-border border rounded-xl p-md">
          <h3 className="font-mono-label text-on-surface-variant text-[11px] uppercase tracking-widest">
            Avg Latency
          </h3>
          <p className="font-display text-2xl font-bold text-on-surface mt-xs">
            {avgLatency}ms
          </p>
        </section>
        <section className="col-span-6 md:col-span-3 bg-surface-container-low thin-border border rounded-xl p-md">
          <h3 className="font-mono-label text-on-surface-variant text-[11px] uppercase tracking-widest">
            Data Transferred
          </h3>
          <p className="font-display text-2xl font-bold text-on-surface mt-xs">
            {totalKb} KB
          </p>
        </section>
        <section className="col-span-6 md:col-span-3 bg-surface-container-low thin-border border rounded-xl p-md">
          <h3 className="font-mono-label text-on-surface-variant text-[11px] uppercase tracking-widest">
            Success Rate
          </h3>
          <p className="font-display text-2xl font-bold text-on-surface mt-xs">
            {successRate}%
          </p>
        </section>

        {/* Request History */}
        <section className="col-span-12 bg-surface-container-low thin-border border rounded-xl overflow-hidden">
          <div className="p-md border-b border-outline-variant bg-surface-container flex items-center justify-between">
            <h3 className="font-mono-label text-on-surface-variant text-[11px] uppercase tracking-widest">
              Request History (Final {snapshot.length})
            </h3>
          </div>
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left font-mono-data text-[12px]">
              <thead>
                <tr className="text-outline border-b border-outline-variant/30 sticky top-0 bg-surface-container-low">
                  <th className="px-md py-3 font-medium">METHOD</th>
                  <th className="px-md py-3 font-medium">PATH</th>
                  <th className="px-md py-3 font-medium">STATUS</th>
                  <th className="px-md py-3 font-medium">LATENCY</th>
                  <th className="px-md py-3 font-medium text-right">
                    TIMESTAMP
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/10">
                {snapshot.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-md py-lg text-center text-on-surface-variant"
                    >
                      No requests were recorded during this session.
                    </td>
                  </tr>
                )}
                {snapshot.map((l) => (
                  <tr key={l.id} className="text-on-surface-variant">
                    <td className="px-md py-3">{l.method}</td>
                    <td className="px-md py-3 text-on-surface">{l.path}</td>
                    <td
                      className={`px-md py-3 ${l.statusCode >= 400 ? "text-error" : "text-emerald-400"}`}
                    >
                      {l.statusCode}
                    </td>
                    <td className="px-md py-3">{l.responseTimeMs}ms</td>
                    <td className="px-md py-3 text-right">
                      {new Date(l.timestamp).toLocaleTimeString()}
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
