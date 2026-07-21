import { useEffect, useState } from "react";
import { fetchTunnels, type Tunnel } from "../api";

interface Props {
  onSelectTunnel: (id: string) => void;
  onBack: () => void;
}

export default function TunnelHistory({ onSelectTunnel, onBack }: Props) {
  const [tunnels, setTunnels] = useState<Tunnel[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchTunnels()
      .then((all) =>
        setTunnels(
          all.filter((t) => t.status === "stopped" || t.status === "down"),
        ),
      )
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  return (
    <main className="flex-1 p-lg">
      <div className="max-w-container-max mx-auto space-y-lg">
        <div className="flex items-center gap-md">
          <button
            onClick={onBack}
            className="text-on-surface-variant hover:text-on-surface transition-colors font-mono-label text-mono-label"
          >
            ← Tunnels
          </button>
          <h2 className="font-headline-sm text-on-surface text-lg">
            Past Tunnels
          </h2>
        </div>

        {loading && (
          <p className="text-on-surface-variant font-body-sm">Loading...</p>
        )}

        {!loading && tunnels.length === 0 && (
          <p className="text-on-surface-variant font-body-sm">
            No stopped tunnels yet — anything you've exposed and stopped will
            show up here.
          </p>
        )}

        {tunnels.length > 0 && (
          <div className="border border-outline-variant rounded-xl bg-surface-container overflow-hidden divide-y divide-outline-variant">
            {tunnels.map((tunnel) => (
              <div
                key={tunnel.id}
                onClick={() => onSelectTunnel(tunnel.id)}
                className="flex items-center justify-between gap-md p-md hover:bg-surface-container-high transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-md">
                  <div
                    className={`w-2.5 h-2.5 rounded-full ${
                      tunnel.status === "down" ? "bg-error" : "bg-outline"
                    }`}
                  />
                  <div>
                    <h4 className="font-headline-sm text-on-surface leading-tight">
                      {tunnel.name}
                    </h4>
                    <p className="font-mono-label text-outline text-[10px] uppercase">
                      localhost:{tunnel.localPort} · {tunnel.status}
                    </p>
                  </div>
                </div>
                <span className="font-mono-data text-outline text-[11px]">
                  {tunnel.stoppedAt
                    ? new Date(tunnel.stoppedAt).toLocaleString()
                    : ""}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
