import Fastify from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import { randomBytes } from "crypto";
import { and, eq, desc, inArray } from "drizzle-orm";
import { createLogStream, logFilePath } from "./logging";
import { processExists, reapOrphanedCloudflared } from "./tunnels/orphans";
import {
  getCloudflaredStatus,
  startCloudflaredSetup,
} from "./cloudflared/installer";
import { getTunnel, startTunnel, stopTunnel, listTunnels } from "./tunnels/manager";
import { getProxyPort, startProxy, stopProxy } from "./proxy/proxy";
import { replayThroughProxy } from "./replay";
import { db, tunnels, trafficLogs, trafficLogSnapshots, requestDetails } from "./db/client";
import { registerClient, broadcast } from "./ws/broadcaster";
import { startRollupScheduler } from "./jobs/rollup";

const fastify = Fastify({ logger: { level: "info", stream: createLogStream() } });

const API_PORT = 4000;

// Only Beacon's own UI may talk to this API from a browser: the packaged
// Neutralino window (fixed port 32100 in neutralino.config.json) and the Vite
// dev server. Reflecting *any* origin (the old `origin: true`) let any website
// the user visited call POST /tunnels and publish arbitrary local ports to the
// internet. Requests with no Origin header (curl, non-browser clients) pass.
const ALLOWED_ORIGINS = new Set([
  "http://localhost:32100",
  "http://127.0.0.1:32100",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);
const ALLOWED_HOSTS = new Set([
  `localhost:${API_PORT}`,
  `127.0.0.1:${API_PORT}`,
  `[::1]:${API_PORT}`,
]);

function isAllowedOrigin(origin: string | undefined): boolean {
  return !origin || ALLOWED_ORIGINS.has(origin);
}

fastify.register(cors, {
  origin: (origin, cb) => cb(null, isAllowedOrigin(origin)),
  methods: ["GET", "POST", "DELETE", "OPTIONS"],
});

// Blocks DNS-rebinding: a hostile page can point its own domain at 127.0.0.1
// and then reach this server as "same origin", so also require a loopback
// Host header.
fastify.addHook("onRequest", async (req, reply) => {
  const host = req.headers.host;
  if (!host || !ALLOWED_HOSTS.has(host)) {
    return reply.status(403).send({ error: "forbidden host" });
  }
});

fastify.register(websocket);

fastify.register(async (instance) => {
  instance.get("/ws", { websocket: true }, (socket, req) => {
    // Browsers don't apply CORS to WebSockets, so check Origin by hand --
    // otherwise any website could stream live traffic logs from this server.
    if (!isAllowedOrigin(req.headers.origin)) {
      socket.close(1008, "origin not allowed");
      return;
    }
    registerClient(socket);
  });
});

async function getRecord(id: string) {
  const [record] = await db.select().from(tunnels).where(eq(tunnels.id, id));
  return record;
}

// Copies the last 500 raw traffic_logs rows for a tunnel into
// traffic_log_snapshots — called once, at the moment a tunnel stops, so its
// "Request History" survives past the 48h raw-log retention window.
async function snapshotTunnelLogs(tunnelId: string) {
  const recentLogs = await db
    .select()
    .from(trafficLogs)
    .where(eq(trafficLogs.tunnelId, tunnelId))
    .orderBy(desc(trafficLogs.timestamp))
    .limit(500);

  if (recentLogs.length === 0) return;

  const now = new Date();
  await db.insert(trafficLogSnapshots).values(
    recentLogs.map((log) => ({
      tunnelId: log.tunnelId,
      timestamp: log.timestamp,
      method: log.method,
      path: log.path,
      statusCode: log.statusCode,
      responseTimeMs: log.responseTimeMs,
      visitorIp: log.visitorIp,
      visitorCountry: log.visitorCountry,
      bytesTransferred: log.bytesTransferred ?? 0,
      snapshotAt: now,
    })),
  );
}

fastify.get("/status", async () => ({ cloudflared: getCloudflaredStatus() }));

// Called by the app when its window closes, so the backend stops tunnels,
// releases the database and exits by itself. (On Windows a process that is
// simply killed gets no chance to clean up -- SIGTERM handlers never run.)
// The custom header forces a CORS preflight, so a web page can't trigger this.
fastify.post("/shutdown", async (req, reply) => {
  if (req.headers["x-beacon-client"] !== "ui") {
    return reply.status(400).send({ error: "missing client header" });
  }
  setImmediate(() => void shutdown("shutdown request from the app"));
  return reply.send({ ok: true });
});

fastify.post<{ Body: { port: number } }>("/tunnels", async (req, reply) => {
  const cf = getCloudflaredStatus();
  if (cf.state !== "ready") {
    if (cf.state === "error") {
      startCloudflaredSetup().catch(() => {}); // retry in the background
    }
    return reply.status(503).send({
      error:
        cf.state === "error"
          ? `Couldn't download the tunnel component (${cf.error}). Check your internet connection -- Beacon is retrying.`
          : `Beacon is still downloading its tunnel component${cf.percent != null ? ` (${cf.percent}%)` : ""}. Try again in a moment.`,
    });
  }

  const { port } = req.body;

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return reply
      .status(400)
      .send({ error: "port must be an integer between 1 and 65535" });
  }
  if (port === API_PORT) {
    return reply
      .status(400)
      .send({ error: "that's Beacon's own port — pick the app you want to share" });
  }

  const id = randomBytes(4).toString("hex");

  await db.insert(tunnels).values({
    id,
    name: `Port ${port}`,
    localPort: port,
    status: "starting",
    createdAt: new Date(),
  });

  broadcast({ type: "tunnel", tunnel: await getRecord(id) });

  let proxyPort: number;
  try {
    proxyPort = await startProxy(id, port);
  } catch (err) {
    fastify.log.error(err, `Failed to start proxy for tunnel ${id}`);
    await db.update(tunnels).set({ status: "down" }).where(eq(tunnels.id, id));
    broadcast({ type: "tunnel", tunnel: await getRecord(id) });
    return reply.status(500).send({ error: "could not start the local proxy" });
  }

  startTunnel(
    id,
    proxyPort, // cloudflared points at the proxy, not the raw app port
    async (url) => {
      await db
        .update(tunnels)
        .set({ publicUrl: url, status: "live" })
        .where(eq(tunnels.id, id));
      broadcast({ type: "tunnel", tunnel: await getRecord(id) });
      fastify.log.info(`Tunnel ${id} live at ${url}`);
    },
    async (code, status) => {
      // Always release the proxy port here, regardless of why the tunnel
      // exited — deliberate stop, crash, or network failure. Leaving it
      // bound is what caused the EADDRINUSE crash on retry.
      stopProxy(id);
      await db
        .update(tunnels)
        .set({
          status,
          stoppedAt: status === "stopped" ? new Date() : undefined,
        })
        .where(eq(tunnels.id, id));
      broadcast({ type: "tunnel", tunnel: await getRecord(id) });
      fastify.log.info(`Tunnel ${id} exited (code ${code}, status: ${status})`);
    },
    (message) => {
      broadcast({ type: "tunnel-error", tunnelId: id, message });
    },
  );

  const spawned = getTunnel(id)?.process.pid;
  if (spawned) {
    await db.update(tunnels).set({ cloudflaredPid: spawned }).where(eq(tunnels.id, id));
  }

  return reply.status(201).send(await getRecord(id));
});

fastify.delete<{ Params: { id: string } }>(
  "/tunnels/:id",
  async (req, reply) => {
    const { id } = req.params;

    const record = await getRecord(id);
    if (!record) {
      return reply.status(404).send({ error: "tunnel not found" });
    }

    // Already stopped: don't snapshot the same logs a second time.
    if (record.status === "stopped") {
      return reply.send(record);
    }

    // Best-effort: kill the process if we still have a handle on it.
    // If the server restarted since this tunnel was created, the in-memory
    // map won't have it anymore — that's fine, we still reconcile the DB below
    // rather than leaving it stuck on a stale "live" status.
    stopTunnel(id);
    stopProxy(id);

    await snapshotTunnelLogs(id);

    await db
      .update(tunnels)
      .set({ status: "stopped", stoppedAt: new Date() })
      .where(eq(tunnels.id, id));

    const updated = await getRecord(id);
    broadcast({ type: "tunnel", tunnel: updated });

    return reply.send(updated);
  },
);

fastify.get("/tunnels", async () => {
  return db.select().from(tunnels);
});

fastify.get("/tunnels/:id", async (req, reply) => {
  const { id } = req.params as { id: string };
  const record = await getRecord(id);
  if (!record) return reply.status(404).send({ error: "not found" });
  return record;
});

fastify.get("/tunnels/:id/logs", async (req, reply) => {
  const { id } = req.params as { id: string };
  const { limit } = req.query as { limit?: string };

  const tunnel = await getRecord(id);
  if (!tunnel) return reply.status(404).send({ error: "tunnel not found" });

  const logs = await db
    .select()
    .from(trafficLogs)
    .where(eq(trafficLogs.tunnelId, id))
    .orderBy(desc(trafficLogs.timestamp))
    .limit(limit ? parseInt(limit, 10) : 50);

  return logs;
});

// Frozen last-500 requests for a stopped tunnel — powers the "past analytics" view
// ── Request details and replay ───────────────────────────────────────────────

function parseHeaders(json: string): Record<string, string | string[]> {
  try {
    return JSON.parse(json);
  } catch {
    return {};
  }
}

async function loadDetails(tunnelId: string, logId: number) {
  const [row] = await db
    .select({ log: trafficLogs, details: requestDetails })
    .from(trafficLogs)
    .innerJoin(requestDetails, eq(requestDetails.logId, trafficLogs.id))
    .where(and(eq(trafficLogs.id, logId), eq(trafficLogs.tunnelId, tunnelId)));
  return row;
}

fastify.get("/tunnels/:id/logs/:logId", async (req, reply) => {
  const { id, logId } = req.params as { id: string; logId: string };
  const row = Number.isInteger(Number(logId)) ? await loadDetails(id, Number(logId)) : undefined;
  if (!row) {
    return reply.status(404).send({
      error: "No details were stored for this request (it is older than 48 hours, or was made before details were captured).",
    });
  }
  const d = row.details;
  return {
    log: row.log,
    request: {
      headers: parseHeaders(d.requestHeaders),
      body: d.requestBody,
      bodySize: d.requestBodySize,
      bodyTruncated: d.requestBodyTruncated,
    },
    response: {
      headers: parseHeaders(d.responseHeaders),
      body: d.responseBody,
      bodySize: d.responseBodySize,
      bodyTruncated: d.responseBodyTruncated,
    },
  };
});

// Sends the stored request again through the tunnel's local proxy. The custom
// header forces a CORS preflight, so a web page can't trigger this.
fastify.post("/tunnels/:id/logs/:logId/replay", async (req, reply) => {
  if (req.headers["x-beacon-client"] !== "ui") {
    return reply.status(400).send({ error: "missing client header" });
  }
  const { id, logId } = req.params as { id: string; logId: string };
  const row = Number.isInteger(Number(logId)) ? await loadDetails(id, Number(logId)) : undefined;
  if (!row) return reply.status(404).send({ error: "No stored details for this request." });

  const proxyPort = getProxyPort(id);
  if (proxyPort === undefined) {
    return reply.status(409).send({ error: "This tunnel isn't running, so there is nothing to replay to." });
  }

  const d = row.details;
  if (d.requestBodyTruncated) {
    return reply.status(422).send({
      error: "The request body was larger than the 64 KB Beacon stores, so it can't be replayed accurately.",
    });
  }
  if (d.requestBodySize > 0 && d.requestBody === null) {
    return reply.status(422).send({
      error: "The request body isn't text (or couldn't be read), so Beacon didn't store it and can't replay it.",
    });
  }
  const headers = parseHeaders(d.requestHeaders);
  if (headers["upgrade"]) {
    return reply.status(422).send({ error: "WebSocket upgrades can't be replayed." });
  }

  try {
    const result = await replayThroughProxy(proxyPort, {
      method: row.log.method,
      path: row.log.path,
      headers,
      body: d.requestBody,
    });
    return result;
  } catch (err) {
    return reply.status(502).send({
      error: `Replay failed: ${err instanceof Error ? err.message : "unknown error"}`,
    });
  }
});

fastify.get("/tunnels/:id/snapshot", async (req, reply) => {
  const { id } = req.params as { id: string };

  const tunnel = await getRecord(id);
  if (!tunnel) return reply.status(404).send({ error: "tunnel not found" });

  const snapshot = await db
    .select()
    .from(trafficLogSnapshots)
    .where(eq(trafficLogSnapshots.tunnelId, id))
    .orderBy(desc(trafficLogSnapshots.timestamp));

  return snapshot;
});

async function start() {
  // Don't block startup on this: if cloudflared has to be downloaded the app
  // used to sit on its "Starting" screen for the whole download (and never
  // came up at all if it failed). Listen right away and report progress via
  // GET /status instead; POST /tunnels answers 503 until it's ready.
  fastify.log.info(`Log file: ${logFilePath()}`);
  fastify.log.info("Checking for cloudflared...");
  startCloudflaredSetup().catch((err) =>
    fastify.log.error(err, "cloudflared setup failed"),
  );

  // A previous run that was killed hard may have left cloudflared processes
  // behind (their PIDs are in the DB). Stop them before anything else.
  const stale = await db
    .select({ pid: tunnels.cloudflaredPid })
    .from(tunnels)
    .where(inArray(tunnels.status, ["starting", "live"]));
  const reaped = reapOrphanedCloudflared(
    stale.map((r) => r.pid).filter((p): p is number => p !== null),
  );
  if (reaped > 0) fastify.log.info(`Stopped ${reaped} leftover cloudflared process(es)`);

  // After a crash or hard kill nothing is actually running, but the DB still
  // says "starting"/"live" -- the UI would show those tunnels as up forever.
  await db
    .update(tunnels)
    .set({ status: "down" })
    .where(inArray(tunnels.status, ["starting", "live"]));

  await fastify.listen({ port: API_PORT });
  startRollupScheduler();
  watchParent();
}

// The app that launched this server passes its own PID. If that process goes
// away -- window closed, crashed, killed from Task Manager, user logged off --
// there is nobody left to use this server, so shut down instead of lingering
// invisibly (which is what kept files locked and blocked updates). Does
// nothing in dev, where no parent PID is passed.
function watchParent() {
  const argPid = process.argv.find((a) => a.startsWith("--parent-pid="));
  const parentPid = Number(argPid ? argPid.split("=")[1] : process.env.BEACON_PARENT_PID);
  if (!Number.isInteger(parentPid) || parentPid <= 0) return;
  // If the PID we were given doesn't exist right now (wrong value, or a
  // launcher that already exited), watching it would shut the server down
  // within seconds of starting. Better to not watch than to kill ourselves.
  if (!processExists(parentPid)) {
    fastify.log.warn(`Parent process ${parentPid} not found at startup; not watching it`);
    return;
  }
  fastify.log.info(`Watching parent process ${parentPid}`);
  setInterval(() => {
    if (!processExists(parentPid)) void shutdown("parent app exited");
  }, 2000);
}

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return; // ignore repeat Ctrl+C while already shutting down
  shuttingDown = true;

  // Whatever goes wrong below, don't linger: the tunnels are already told to
  // stop first, so a forced exit here still leaves nothing running.
  setTimeout(() => process.exit(0), 8000).unref();

  fastify.log.info(`Received ${signal} — shutting down gracefully...`);

  const active = listTunnels();
  fastify.log.info(`Stopping ${active.length} active tunnel(s)...`);

  await Promise.all(
    active.map(async (tunnel) => {
      stopTunnel(tunnel.id);
      stopProxy(tunnel.id);
      try {
        await snapshotTunnelLogs(tunnel.id);
        await db
          .update(tunnels)
          .set({ status: "stopped", stoppedAt: new Date() })
          .where(eq(tunnels.id, tunnel.id));
      } catch (err) {
        fastify.log.error(err, `Failed to mark tunnel ${tunnel.id} as stopped`);
      }
    }),
  );

  await fastify.close();
  fastify.log.info("Shutdown complete.");
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

// Neutralino extension lifecycle: listen for exit signal from Neutralino window
process.stdin.on("data", (data) => {
  const message = data.toString().trim();
  if (message === "NL_EXT_EXIT") {
    fastify.log.info(
      "Received NL_EXT_EXIT from Neutralino — initiating graceful shutdown",
    );
    shutdown("NL_EXT_EXIT").catch((err) => {
      fastify.log.error(err, "Error during Neutralino-triggered shutdown");
      process.exit(1);
    });
  }
});

process.on("uncaughtException", (err) => {
  fastify.log.fatal(err, "Uncaught exception");
  setTimeout(() => process.exit(1), 200);
});
process.on("unhandledRejection", (err) => {
  fastify.log.error(err, "Unhandled promise rejection");
});

start().catch((err) => {
  fastify.log.error(err);
  process.exit(1);
});
