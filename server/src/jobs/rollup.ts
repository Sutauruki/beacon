import { lt } from "drizzle-orm";
import { db, trafficLogs, trafficRollups } from "../db/client";

const RAW_LOG_RETENTION_MS = 0.5 * 60 * 60 * 1000; // 30min

// Floors a timestamp down to the start of its minute — the bucket key.
function toMinuteBucket(date: Date): number {
  const d = new Date(date);
  d.setSeconds(0, 0);
  return d.getTime();
}

export async function runRollup() {
  const cutoff = new Date(Date.now() - RAW_LOG_RETENTION_MS);

  const oldLogs = await db
    .select()
    .from(trafficLogs)
    .where(lt(trafficLogs.timestamp, cutoff));
  if (oldLogs.length === 0) return;

  // Group by tunnel + minute bucket
  const buckets = new Map<string, typeof oldLogs>();
  for (const log of oldLogs) {
    const key = `${log.tunnelId}:${toMinuteBucket(log.timestamp)}`;
    const bucket = buckets.get(key) ?? [];
    bucket.push(log);
    buckets.set(key, bucket);
  }

  for (const [key, logs] of buckets) {
    const [tunnelId, bucketStartMs] = key.split(":");
    const requestCount = logs.length;
    const avgResponseTimeMs =
      logs.reduce((sum, l) => sum + l.responseTimeMs, 0) / requestCount;
    const bytesTransferred = logs.reduce(
      (sum, l) => sum + (l.bytesTransferred ?? 0),
      0,
    );

    let count2xx = 0,
      count3xx = 0,
      count4xx = 0,
      count5xx = 0;
    for (const l of logs) {
      if (l.statusCode < 300) count2xx++;
      else if (l.statusCode < 400) count3xx++;
      else if (l.statusCode < 500) count4xx++;
      else count5xx++;
    }

    await db.insert(trafficRollups).values({
      tunnelId,
      bucketStart: new Date(parseInt(bucketStartMs, 10)),
      requestCount,
      avgResponseTimeMs,
      count2xx,
      count3xx,
      count4xx,
      count5xx,
      bytesTransferred,
    });
  }

  // Now that they're safely aggregated, prune the raw rows
  await db.delete(trafficLogs).where(lt(trafficLogs.timestamp, cutoff));

  console.log(
    `Rollup: aggregated ${oldLogs.length} raw logs into ${buckets.size} buckets, pruned raw rows older than 48h.`,
  );
}

export function startRollupScheduler() {
  // Run once on startup (catches anything that piled up while the app was
  // off), then every hour thereafter — no need for anything finer-grained
  // since this only touches logs already older than 48h.
  runRollup().catch((err) => console.error("Rollup job failed:", err));
  setInterval(
    () => {
      runRollup().catch((err) => console.error("Rollup job failed:", err));
    },
    60 * 60 * 1000,
  );
}
