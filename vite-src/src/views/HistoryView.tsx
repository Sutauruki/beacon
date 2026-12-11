import { ChevronRight, History } from "lucide-react";
import type { Tunnel } from "../api";
import { Lamp, tunnelLampState } from "../components/ui";
import { durationBetween, fullDate } from "../lib/format";

export default function HistoryView({
  past,
  onSelect,
}: {
  past: Tunnel[];
  onSelect: (id: string) => void;
}) {
  const sorted = [...past].sort(
    (a, b) =>
      new Date(b.stoppedAt ?? b.createdAt).getTime() -
      new Date(a.stoppedAt ?? a.createdAt).getTime(),
  );

  return (
    <div className="flex min-h-0 flex-1 animate-view-in flex-col">
      <div className="flex-none border-b border-line px-5 py-4">
        <h1 className="text-lg font-semibold tracking-tight text-hi">History</h1>
        <p className="text-sm text-dim">
          Tunnels you've stopped, with the requests they handled.
        </p>
      </div>

      {sorted.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <History size={24} className="mb-2 text-faint" />
          <p className="text-base font-medium text-hi">No past tunnels yet</p>
          <p className="mt-0.5 max-w-xs text-sm text-dim">
            When you stop a tunnel, its summary and final requests are kept here.
          </p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <div className="overflow-hidden rounded-lg border border-line bg-raised/50">
            <div className="grid grid-cols-[1.2fr_1.2fr_1fr_.8fr_24px] gap-3 border-b border-line px-4 py-1.5 text-xs text-faint">
              <span>Tunnel</span>
              <span>Result</span>
              <span>Ended</span>
              <span>Ran for</span>
              <span />
            </div>
            {sorted.map((t) => (
              <button
                key={t.id}
                onClick={() => onSelect(t.id)}
                className="grid w-full grid-cols-[1.2fr_1.2fr_1fr_.8fr_24px] items-center gap-3 border-b border-line/60 px-4 py-2.5 text-left transition-colors last:border-b-0 hover:bg-hover/60"
              >
                <span className="flex items-center gap-2.5">
                  <Lamp state={tunnelLampState(t.status)} />
                  <span className="font-medium text-hi">localhost:{t.localPort}</span>
                </span>
                <span className={t.status === "down" ? "text-bad" : "text-dim"}>
                  {t.status === "down" ? "Ended unexpectedly" : "Stopped"}
                </span>
                <span className="tabular text-dim">
                  {t.stoppedAt ? fullDate(t.stoppedAt) : "—"}
                </span>
                <span className="tabular text-dim">
                  {t.stoppedAt ? durationBetween(t.createdAt, t.stoppedAt) : "—"}
                </span>
                <ChevronRight size={14} className="text-faint" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
