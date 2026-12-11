import type { TrafficLog } from "../api";

const BUCKETS = 60;
const SPAN_MS = 5000; // 60 × 5 s = the last five minutes

/** Requests per 5 s over the last five minutes. Older bars fade, so recent
 *  traffic reads like a signal dying away -- the one decorative idea in the
 *  app, and it's also the information. */
export default function SignalChart({
  logs,
  now,
}: {
  logs: TrafficLog[];
  now: number;
}) {
  const counts = new Array<number>(BUCKETS).fill(0);
  for (const l of logs) {
    const age = now - new Date(l.timestamp).getTime();
    if (age < 0 || age >= BUCKETS * SPAN_MS) continue;
    counts[BUCKETS - 1 - Math.floor(age / SPAN_MS)]++;
  }
  const peak = Math.max(...counts, 1);
  const total = counts.reduce((a, b) => a + b, 0);

  return (
    <section className="rounded-lg border border-line bg-raised/50 p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-base font-semibold text-hi">Traffic</h2>
        <span className="tabular text-xs text-dim">
          {total === 0
            ? "No requests in the last 5 minutes"
            : `${total} in the last 5 minutes · busiest 5 s: ${peak}`}
        </span>
      </div>
      <div className="flex h-20 items-end gap-[2px]" role="img" aria-label="Requests over the last five minutes">
        {counts.map((c, i) => (
          <div
            key={i}
            title={`${c} ${c === 1 ? "request" : "requests"}`}
            className={`min-w-0 flex-1 rounded-t-[2px] ${c === 0 ? "bg-line" : "bg-lamp"}`}
            style={{
              height: c === 0 ? 2 : `${Math.max(8, (c / peak) * 100)}%`,
              opacity: c === 0 ? 1 : 0.3 + 0.7 * (i / (BUCKETS - 1)),
            }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-faint">
        <span>5 min ago</span>
        <span>now</span>
      </div>
    </section>
  );
}
