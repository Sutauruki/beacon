import Fastify from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import { randomBytes } from "crypto";
import { eq, desc } from "drizzle-orm";
import { ensureCloudflaredInstalled } from "./cloudflared/installer";
import { startTunnel, stopTunnel, listTunnels } from "./tunnels/manager";
import { startProxy, stopProxy, getProxyPort } from "./proxy/proxy";
import { db, tunnels, trafficLogs, trafficLogSnapshots } from "./db/client";
import { registerClient, broadcast } from "./ws/broadcaster";
import { startRollupScheduler } from "./jobs/rollup";

const fastify = Fastify({ logger: true });

fastify.register(cors, {
  origin: true, // reflects the request's origin — fine for a local-only dev tool; tighten later if needed
  methods: ["GET", "POST", "DELETE", "OPTIONS"],
});

fastify.register(websocket);

fastify.register(async (instance) => {
  instance.get("/ws", { websocket: true }, (socket) => {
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

fastify.post<{ Body: { port: number } }>("/tunnels", async (req, reply) => {
  const { port } = req.body;

  if (!port || typeof port !== "number") {
    return reply.status(400).send({ error: "port (number) is required" });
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

  const proxyPort = startProxy(id, port);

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
  fastify.log.info("Checking for cloudflared...");
  await ensureCloudflaredInstalled();

  await fastify.listen({ port: 4000 });
  startRollupScheduler();
}

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return; // ignore repeat Ctrl+C while already shutting down
  shuttingDown = true;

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

start().catch((err) => {
  fastify.log.error(err);
  process.exit(1);
});
