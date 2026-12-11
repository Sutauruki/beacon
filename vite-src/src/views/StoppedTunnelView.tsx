import { useEffect, useState } from "react";
import { ChevronLeft, Loader2, RotateCcw } from "lucide-react";
import { createTunnel, fetchTunnelSnapshot, type TrafficLog, type Tunnel } from "../api";
import { Button, Lamp, StatStrip, tunnelLampState } from "../components/ui";
import RequestTable from "../components/RequestTable";
import { useToast } from "../components/Toasts";
import { useTunnels } from "../state/tunnels";
import { durationBetween, formatBytes, formatMs, fullDate, percentile } from "../lib/format";

export default function StoppedTunnelView({
  tunnel,
  onBack,
  onRestarted,
}: {
  tunnel: Tunnel;
  /** present when the user came from History */
  onBack?: () => void;
  onRestarted: (newId: string) => void;
}) {
  const { toast } = useToast();
  const { upsert } = useTunnels();
  const [snapshot, setSnapshot] = useState<TrafficLog[] | null>(null);
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    setSnapshot(null);
    fetchTunnelSnapshot(tunnel.id)
      .then(setSnapshot)
      .catch((err) => {
        console.error(err);
        setSnapshot([]);
      });
  }, [tunnel.id]);

  async function handleRestart() {
    setRestarting(true);
    try {
      const fresh = await createTunnel(tunnel.localPort);
      upsert(fresh);
      onRestarted(fresh.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't restart the tunnel", "error");
      setRestarting(false);
    }
  }

  const logs = snapshot ?? [];
  const failed = tunnel.status === "down";
  const ranFor = tunnel.stoppedAt ? durationBetween(tunnel.createdAt, tunnel.stoppedAt) : null;
  const success = logs.filter((l) => l.statusCode < 400).length;

  return (
    <div className="flex min-h-0 flex-1 animate-view-in flex-col">
      <div className="flex-none border-b border-line px-5 pb-3 pt-4">
        {onBack && (
          <button
            onClick={onBack}
            className="-ml-1 mb-2 flex items-center gap-0.5 rounded px-1 text-sm text-dim hover:text-hi"
          >
            <ChevronLeft size={14} />
            History
          </button>
        )}
        <div className="flex items-center gap-3">
          <Lamp state={tunnelLampState(tunnel.status)} />
          <h1 className="text-lg font-semibold tracking-tight text-hi">
            localhost:{tunnel.localPort}
          </h1>
          <span className={`text-sm ${failed ? "text-bad" : "text-dim"}`}>
            {failed ? "Ended unexpectedly" : "Stopped"}
            {tunnel.stoppedAt && ` ${fullDate(tunnel.stoppedAt)}`}
            {ranFor && `, after ${ranFor}`}
          </span>
          <span className="flex-1" />
          <Button variant="primary" onClick={handleRestart} disabled={restarting}>
            {restarting ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
            Start again
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        <StatStrip
          items={[
            { label: "Requests", value: snapshot ? logs.length : "…" },
            {
              label: "Median latency",
              value: logs.length ? formatMs(percentile(logs.map((l) => l.responseTimeMs), 50)) : "—",
            },
            {
              label: "Data sent",
              value: formatBytes(logs.reduce((s, l) => s + l.bytesTransferred, 0)),
            },
            {
              label: "Succeeded",
              value: logs.length ? `${Math.round((success / logs.length) * 100)}%` : "—",
            },
          ]}
        />
        <RequestTable
          logs={logs}
          title={snapshot ? `Final ${logs.length} requests` : "Requests"}
          emptyTitle={snapshot ? "No requests in this session" : "Loading…"}
          emptyHint="Nothing reached this tunnel while it was running."
        />
      </div>
    </div>
  );
}
