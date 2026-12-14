import { useMemo, useState } from "react";
import { Radio, Search } from "lucide-react";
import type { TrafficLog } from "../api";
import { clockTime, formatMs, statusClass } from "../lib/format";

const STATUS_TEXT = {
  ok: "text-ok",
  info: "text-info",
  warn: "text-warn",
  bad: "text-bad",
} as const;

const MAX_ROWS = 200;

export default function RequestTable({
  logs,
  title,
  emptyTitle,
  emptyHint,
  now,
  selectedId,
  onSelect,
}: {
  logs: TrafficLog[];
  title: string;
  emptyTitle: string;
  emptyHint: string;
  /** current time, so rows that just arrived can flash once */
  now?: number;
  /** when given, rows are clickable (used to open the request details) */
  selectedId?: number | null;
  onSelect?: (log: TrafficLog) => void;
}) {
  const [query, setQuery] = useState("");

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? logs.filter((l) =>
          `${l.method} ${l.path} ${l.statusCode}`.toLowerCase().includes(q),
        )
      : logs;
    return filtered.slice(0, MAX_ROWS);
  }, [logs, query]);

  return (
    <section className="overflow-hidden rounded-lg border border-line bg-raised/50">
      <div className="flex h-10 items-center justify-between border-b border-line px-4">
        <h2 className="text-base font-semibold text-hi">{title}</h2>
        <label className="relative">
          <Search
            size={13}
            className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-faint"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter requests"
            className="h-7 w-44 rounded border border-line bg-inset pl-7 pr-2 text-sm text-hi placeholder:text-faint focus:border-line-strong"
          />
        </label>
      </div>

      {logs.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-10 text-center">
          <Radio size={22} className="mb-2 text-faint" />
          <p className="text-base font-medium text-hi">{emptyTitle}</p>
          <p className="mt-0.5 max-w-sm text-sm text-dim">{emptyHint}</p>
        </div>
      ) : rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-dim">
          No requests match “{query}”.
        </p>
      ) : (
        <table className="w-full table-fixed text-left font-mono text-[12px]">
          <colgroup>
            <col className="w-[84px]" />
            <col className="w-[72px]" />
            <col />
            <col className="w-[64px]" />
            <col className="w-[84px]" />
            <col className="w-[190px]" />
          </colgroup>
          <thead>
            <tr className="sticky top-0 z-10 bg-raised text-xs font-medium text-faint [&>th]:border-b [&>th]:border-line [&>th]:px-4 [&>th]:py-1.5 [&>th]:font-sans [&>th]:font-medium">
              <th>Time</th>
              <th>Method</th>
              <th>Path</th>
              <th>Status</th>
              <th>Latency</th>
              <th className="text-right">Visitor</th>
            </tr>
          </thead>
          <tbody className="selectable [&>tr>td]:px-4 [&>tr>td]:py-1.5">
            {rows.map((l) => {
              const fresh =
                now !== undefined &&
                now - new Date(l.timestamp).getTime() < 3000;
              return (
                <tr
                  key={l.id}
                  onClick={
                    onSelect
                      ? () => {
                          // dragging to copy text from a row shouldn't open it
                          if (window.getSelection()?.toString()) return;
                          onSelect(l);
                        }
                      : undefined
                  }
                  className={`border-b border-line/60 last:border-b-0 ${
                    onSelect ? "cursor-pointer" : ""
                  } ${selectedId === l.id ? "bg-hover" : "hover:bg-hover/60"} ${
                    fresh ? "animate-row-in" : ""
                  }`}
                >
                  <td className="tabular text-faint">{clockTime(l.timestamp)}</td>
                  <td className="font-semibold text-dim">{l.method}</td>
                  <td className="truncate text-hi" title={l.path}>
                    {l.path}
                  </td>
                  <td
                    className={`tabular font-semibold ${STATUS_TEXT[statusClass(l.statusCode)]}`}
                  >
                    {l.statusCode}
                  </td>
                  <td className="tabular text-dim">{formatMs(l.responseTimeMs)}</td>
                  <td className="truncate text-right text-faint">
                    {l.visitorCountry ? `${l.visitorCountry} · ` : ""}
                    {l.visitorIp ?? "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
