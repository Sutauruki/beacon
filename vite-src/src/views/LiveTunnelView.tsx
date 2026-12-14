import { useCallback, useEffect, useState } from "react";
import { Check, Copy, ExternalLink, QrCode, Square } from "lucide-react";
import {
  fetchTunnelLogs,
  stopTunnel,
  type TrafficLog,
  type Tunnel,
} from "../api";
import { Button, Lamp, StatStrip, tunnelLampState } from "../components/ui";
import RequestTable from "../components/RequestTable";
import RequestDetailPanel from "../components/RequestDetailPanel";
import QrPopover from "../components/QrPopover";
import SignalChart from "../components/SignalChart";
import { useToast } from "../components/Toasts";
import { useLiveLogs } from "../state/tunnels";
import { formatMs, percentile, statusClass } from "../lib/format";
import { openExternal } from "../lib/neutralino";

const LOG_LIMIT = 300;

const STATUS_ROWS = [
  { key: "ok", label: "Success (2xx)", bar: "bg-ok" },
  { key: "info", label: "Redirect (3xx)", bar: "bg-info" },
  { key: "warn", label: "Client error (4xx)", bar: "bg-warn" },
  { key: "bad", label: "Server error (5xx)", bar: "bg-bad" },
] as const;

export default function LiveTunnelView({ tunnel }: { tunnel: Tunnel }) {
  const { toast } = useToast();
  const [logs, setLogs] = useState<TrafficLog[]>([]);
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [selected, setSelected] = useState<TrafficLog | null>(null);
  const [showQr, setShowQr] = useState(false);

  const load = useCallback(async () => {
    try {
      setLogs(await fetchTunnelLogs(tunnel.id, LOG_LIMIT));
    } catch (err) {
      console.error(err);
    }
  }, [tunnel.id]);

  useEffect(() => {
    setLogs([]);
    setSelected(null);
    setShowQr(false);
    void load();
    const poll = setInterval(load, 15000); // fallback; the socket is the live path
    return () => clearInterval(poll);
  }, [load]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  useLiveLogs(tunnel.id, (log) =>
    setLogs((prev) => [log, ...prev].slice(0, LOG_LIMIT)),
  );

  const url = tunnel.publicUrl;
  const isLive = tunnel.status === "live";

  const copyUrl = useCallback(() => {
    if (!url) return;
    void navigator.clipboard.writeText(url);
    setCopied(true);
    toast("Link copied");
    setTimeout(() => setCopied(false), 1800);
  }, [url, toast]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        copyUrl();
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "q") {
        e.preventDefault();
        if (url) setShowQr((v) => !v);
      } else if (e.key === "Escape") {
        setSelected(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [copyUrl, url]);

  async function handleStop() {
    setStopping(true);
    try {
      await stopTunnel(tunnel.id);
      // The socket pushes the "stopped" state; the app switches to the
      // session summary on its own.
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Couldn't stop the tunnel",
        "error",
      );
      setStopping(false);
    }
  }

  // ── derived numbers ──
  const total = logs.length;
  const lastMinute = logs.filter(
    (l) => now - new Date(l.timestamp).getTime() < 60000,
  ).length;
  const latencies = logs.map((l) => l.responseTimeMs);
  const errors = logs.filter((l) => l.statusCode >= 400).length;

  const statusCounts = { ok: 0, info: 0, warn: 0, bad: 0 };
  logs.forEach((l) => statusCounts[statusClass(l.statusCode)]++);

  const topRoutes = topN(logs.map((l) => l.path));
  const topCountries = topN(
    logs.map((l) => l.visitorCountry).filter((c): c is string => !!c),
  );

  return (
    <div className="flex min-h-0 flex-1 animate-view-in flex-col">
      <div className="flex-none border-b border-line px-5 pb-3 pt-4">
        <div className="flex items-center gap-3">
          <Lamp state={tunnelLampState(tunnel.status)} />
          <h1 className="text-lg font-semibold tracking-tight text-hi">
            localhost:{tunnel.localPort}
          </h1>
          <span className="text-sm text-dim">
            {isLive ? "Shared with the internet" : "Connecting to Cloudflare…"}
          </span>
          <span className="flex-1" />
          <Button variant="danger" onClick={handleStop} disabled={stopping}>
            <Square size={11} fill="currentColor" />
            {stopping ? "Stopping…" : "Stop sharing"}
          </Button>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <div className="flex h-9 min-w-0 flex-1 items-center rounded border border-line-strong bg-inset px-3 font-mono text-[13px]">
            {url ? (
              <span className="selectable truncate text-lamp">{url}</span>
            ) : (
              <span className="h-3 w-64 animate-shimmer rounded bg-[linear-gradient(90deg,rgb(var(--line))_25%,rgb(var(--line-strong))_50%,rgb(var(--line))_75%)] bg-[length:200%_100%]" />
            )}
          </div>
          <Button
            onClick={copyUrl}
            disabled={!url}
            title="Copy link (Ctrl Shift C)"
            className="h-9"
          >
            {copied ? (
              <Check size={14} className="text-ok" />
            ) : (
              <Copy size={14} />
            )}
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button
            onClick={() => url && void openExternal(url)}
            disabled={!url}
            className="h-9"
          >
            <ExternalLink size={14} />
            Open
          </Button>
          <div className="relative">
            <Button
              data-qr-toggle
              onClick={() => setShowQr((v) => !v)}
              disabled={!url}
              title="Show a QR code to open the link on your phone (Ctrl Shift Q)"
              className="h-9"
            >
              <QrCode size={14} />
              QR code
            </Button>
            {showQr && url && (
              <QrPopover url={url} onClose={() => setShowQr(false)} />
            )}
          </div>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <StatStrip
            items={[
              {
                label: "Requests",
                value: total,
                hint: total >= LOG_LIMIT ? `latest ${LOG_LIMIT}` : undefined,
              },
              { label: "Last minute", value: lastMinute, hint: "requests" },
              {
                label: "Median latency",
                value: total ? formatMs(percentile(latencies, 50)) : "—",
                hint: total
                  ? `95th: ${formatMs(percentile(latencies, 95))}`
                  : undefined,
              },
              {
                label: "Errors",
                value: total ? `${Math.round((errors / total) * 100)}%` : "—",
                hint: total ? `${errors} of ${total}` : undefined,
              },
            ]}
          />

          <SignalChart logs={logs} now={now} />

          <section className="grid grid-cols-3 divide-x divide-line overflow-hidden rounded-lg border border-line bg-raised/50 [&>div]:p-4">
            <div>
              <h2 className="mb-3 text-base font-semibold text-hi">
                Responses
              </h2>
              <div className="mb-3 flex h-1.5 overflow-hidden rounded-full bg-line">
                {STATUS_ROWS.map((r) =>
                  statusCounts[r.key] ? (
                    <div
                      key={r.key}
                      className={r.bar}
                      style={{
                        width: `${(statusCounts[r.key] / total) * 100}%`,
                      }}
                    />
                  ) : null,
                )}
              </div>
              <ul className="space-y-1">
                {STATUS_ROWS.map((r) => (
                  <li key={r.key} className="flex items-center gap-2 text-sm">
                    <span className={`h-2 w-2 rounded-[2px] ${r.bar}`} />
                    <span className="flex-1 text-dim">{r.label}</span>
                    <span className="tabular text-hi">
                      {statusCounts[r.key]}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <RankList
              title="Busiest paths"
              rows={topRoutes}
              empty="No requests yet."
              mono
            />
            <RankList
              title="Visitors from"
              rows={topCountries}
              empty="Country appears once visitors arrive."
            />
          </section>

          <RequestTable
            logs={logs}
            now={now}
            title="Requests"
            selectedId={selected?.id ?? null}
            onSelect={(l) =>
              setSelected((cur) => (cur?.id === l.id ? null : l))
            }
            emptyTitle="Waiting for the first request"
            emptyHint={
              isLive
                ? "Open your public link in a browser and it will show up here instantly."
                : "Once the link is ready, requests will appear here as they arrive."
            }
          />
        </div>
        {selected && (
          <RequestDetailPanel
            tunnel={tunnel}
            log={selected}
            canReplay={isLive}
            onClose={() => setSelected(null)}
          />
        )}
      </div>
    </div>
  );
}

function topN(values: string[], n = 5): [string, number][] {
  const counts = new Map<string, number>();
  values.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

function RankList({
  title,
  rows,
  empty,
  mono,
}: {
  title: string;
  rows: [string, number][];
  empty: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <h2 className="mb-3 text-base font-semibold text-hi">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-faint">{empty}</p>
      ) : (
        <ul className="space-y-1">
          {rows.map(([name, count]) => (
            <li key={name} className="flex items-center gap-3 text-sm">
              <span
                className={`flex-1 truncate text-dim ${mono ? "font-mono text-[12px]" : ""}`}
                title={name}
              >
                {name}
              </span>
              <span className="tabular text-hi">{count}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
