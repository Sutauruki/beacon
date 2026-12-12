import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";

// ─────────────────────────────────────────────
// tunnels — one row per tunnel instance (active or historical)
// ─────────────────────────────────────────────
export const tunnels = sqliteTable("tunnels", {
  id: text("id").primaryKey(), // e.g. "tx-0192-bcn" — human-scannable, matches UI
  name: text("name").notNull(), // e.g. "Next.js App" — user-facing label
  localPort: integer("local_port").notNull(),
  protocol: text("protocol").notNull().default("http"), // 'http' | 'https' | 'tcp'
  customHostname: text("custom_hostname"), // optional, user-provided label — NOT the real routable URL
  publicUrl: text("public_url"), // the actual *.trycloudflare.com URL — null until cloudflared assigns it
  status: text("status").notNull().default("starting"), // 'starting' | 'live' | 'stopped' | 'down'
  cloudflaredPid: integer("cloudflared_pid"), // OS process id of this tunnel's cloudflared, so a later start can clean it up after a hard kill
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  stoppedAt: integer("stopped_at", { mode: "timestamp" }),
});

// ─────────────────────────────────────────────
// traffic_logs — raw per-request logs, short-lived (48h retention)
// ─────────────────────────────────────────────
export const trafficLogs = sqliteTable("traffic_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tunnelId: text("tunnel_id")
    .notNull()
    .references(() => tunnels.id),
  timestamp: integer("timestamp", { mode: "timestamp" }).notNull(),
  method: text("method").notNull(), // GET, POST, etc.
  path: text("path").notNull(), // /api/v1/user
  statusCode: integer("status_code").notNull(),
  responseTimeMs: real("response_time_ms").notNull(),
  visitorIp: text("visitor_ip"),
  visitorCountry: text("visitor_country"), // resolved at write-time via GeoLite2, not query-time
  bytesTransferred: integer("bytes_transferred").default(0),
});

// ─────────────────────────────────────────────
// traffic_rollups — per-minute aggregates, long-lived
// Raw logs older than 48h get compacted into this, then deleted.
// ─────────────────────────────────────────────
export const trafficRollups = sqliteTable("traffic_rollups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tunnelId: text("tunnel_id")
    .notNull()
    .references(() => tunnels.id),
  bucketStart: integer("bucket_start", { mode: "timestamp" }).notNull(), // floored to the minute
  requestCount: integer("request_count").notNull().default(0),
  avgResponseTimeMs: real("avg_response_time_ms").notNull().default(0),
  count2xx: integer("count_2xx").notNull().default(0),
  count3xx: integer("count_3xx").notNull().default(0),
  count4xx: integer("count_4xx").notNull().default(0),
  count5xx: integer("count_5xx").notNull().default(0),
  bytesTransferred: integer("bytes_transferred").notNull().default(0),
  // top route / top country per bucket are deliberately NOT stored here —
  // see note below on why that's computed from raw logs before they age out.
});

// ─────────────────────────────────────────────
// traffic_log_snapshots — last 500 raw requests per tunnel, frozen on stop.
// Populated once, when a tunnel transitions to 'stopped' — copy its most
// recent 500 traffic_logs rows here. Retained 90 days, then purged.
// This is what powers "Request History (Final 500)" on the stopped-tunnel
// screen, independent of the 48h raw-log window.
// ─────────────────────────────────────────────
export const trafficLogSnapshots = sqliteTable("traffic_log_snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tunnelId: text("tunnel_id")
    .notNull()
    .references(() => tunnels.id),
  timestamp: integer("timestamp", { mode: "timestamp" }).notNull(),
  method: text("method").notNull(),
  path: text("path").notNull(),
  statusCode: integer("status_code").notNull(),
  responseTimeMs: real("response_time_ms").notNull(),
  visitorIp: text("visitor_ip"),
  visitorCountry: text("visitor_country"),
  bytesTransferred: integer("bytes_transferred").notNull().default(0),
  snapshotAt: integer("snapshot_at", { mode: "timestamp" }).notNull(), // when this row was frozen — drives the 90-day purge
});
