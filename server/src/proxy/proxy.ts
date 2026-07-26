import http from "http";
import net from "net";
import geoip from "geoip-lite";
import { db, trafficLogs } from "../db/client";
import { broadcast } from "../ws/broadcaster";

const PROXY_PORT_OFFSET = 10000;

export function getProxyPort(localPort: number): number {
  return localPort + PROXY_PORT_OFFSET;
}

interface RunningProxy {
  server: http.Server;
  tunnelId: string;
}

const proxies = new Map<string, RunningProxy>();

export function startProxy(tunnelId: string, localPort: number): number {
  const proxyPort = getProxyPort(localPort);

  const server = http.createServer((clientReq, clientRes) => {
    const startTime = Date.now();
    const chunks: Buffer[] = [];

    // Visitor's connection resetting mid-request (ECONNRESET etc.) is
    // normal over a tunnel -- without this handler it's an unhandled
    // 'error' event, which crashes the whole process, not just this request.
    clientReq.on("error", (err: NodeJS.ErrnoException) => {
      console.error(
        `Client request error for tunnel ${tunnelId}:`,
        err.message,
      );
    });

    const attemptRequest = (host: string, isRetry: boolean) => {
      const proxyReq = http.request(
        {
          host,
          port: localPort,
          path: clientReq.url,
          method: clientReq.method,
          headers: clientReq.headers,
        },
        (proxyRes) => {
          clientRes.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
          proxyRes.on("data", (chunk) => chunks.push(chunk));
          proxyRes.pipe(clientRes);

          proxyRes.on("end", () => {
            const responseTimeMs = Date.now() - startTime;
            const bytesTransferred = chunks.reduce(
              (sum, c) => sum + c.length,
              0,
            );

            // cloudflared connects to us over localhost, so the raw socket
            // address is always cloudflared's own connection, never the real
            // visitor. Cloudflare adds the real client IP in this header —
            // fall back to the socket only for direct local testing without
            // a tunnel in front (where the header won't be present).
            const cfHeader = clientReq.headers["cf-connecting-ip"];
            const visitorIp =
              (Array.isArray(cfHeader) ? cfHeader[0] : cfHeader) ??
              clientReq.socket.remoteAddress ??
              null;

            const geo = visitorIp ? geoip.lookup(visitorIp) : null;

            db.insert(trafficLogs)
              .values({
                tunnelId,
                timestamp: new Date(),
                method: clientReq.method ?? "GET",
                path: clientReq.url ?? "/",
                statusCode: proxyRes.statusCode ?? 0,
                responseTimeMs,
                visitorIp,
                visitorCountry: geo?.country ?? null,
                bytesTransferred,
              })
              .returning()
              .then(([log]) => broadcast({ type: "log", tunnelId, log }))
              .catch((err) => console.error("Failed to log request:", err));
          });
        },
      );

      proxyReq.on("error", (err: NodeJS.ErrnoException) => {
        // Local app may only be bound to one loopback family (IPv4 or IPv6).
        // First attempt uses 127.0.0.1 — if that's refused, retry once on ::1
        // before giving up. Covers Vite and similar tools that bind IPv6-only.
        if (!isRetry && err.code === "ECONNREFUSED") {
          attemptRequest("::1", true);
          return;
        }
        console.error(`Proxy error for tunnel ${tunnelId}:`, err.message);
        clientRes.writeHead(502);
        clientRes.end("Bad Gateway — local app unreachable");
      });

      clientReq.pipe(proxyReq);
    };

    attemptRequest("127.0.0.1", false);
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    // Without this handler, an unhandled 'error' event on a Node server
    // crashes the entire process — this is what took down the whole app
    // when a leaked proxy from a failed tunnel left the port occupied.
    if (err.code === "EADDRINUSE") {
      console.error(
        `Proxy port ${proxyPort} for tunnel ${tunnelId} is already in use — a previous tunnel on this port may not have been cleaned up properly.`,
      );
    } else {
      console.error(`Proxy server error for tunnel ${tunnelId}:`, err.message);
    }
    proxies.delete(tunnelId);
  });

  // WebSocket / Upgrade traffic doesn't go through the request/response
  // path above at all — it needs a raw socket pipe. Without this handler,
  // any WS handshake (dev-server HMR, chat features, etc. in whatever's
  // being tunneled) has nowhere to go, and the resulting malformed traffic
  // is what surfaces upstream as "Parse Error: Expected HTTP/, RTSP/ or
  // ICE/" — Node's HTTP client parser choking on non-HTTP-response bytes.
  server.on("upgrade", (req, clientSocket, head) => {
    // The visitor/tunnel side of the WS pipe resetting (ECONNRESET etc.) is
    // normal, especially over a cloudflared tunnel -- without this handler
    // it's an unhandled 'error' event, which crashes the whole process.
    // proxySocket (below) already had this; clientSocket didn't, and that
    // gap is what actually took the process down.
    clientSocket.on("error", (err: NodeJS.ErrnoException) => {
      console.error(`Client socket error for tunnel ${tunnelId}:`, err.message);
      proxySocket?.destroy();
    });

    let proxySocket: net.Socket | undefined;

    const attemptUpgrade = (host: string, isRetry: boolean) => {
      const sock = net.connect(localPort, host, () => {
        const headerLines = Object.entries(req.headers)
          .flatMap(([key, value]) =>
            Array.isArray(value)
              ? value.map((v) => `${key}: ${v}`)
              : [`${key}: ${value}`],
          )
          .join("\r\n");
        sock.write(
          `${req.method} ${req.url} HTTP/1.1\r\n${headerLines}\r\n\r\n`,
        );
        if (head?.length) sock.write(head);
        sock.pipe(clientSocket);
        clientSocket.pipe(sock);
      });
      proxySocket = sock;

      sock.on("error", (err: NodeJS.ErrnoException) => {
        // Same IPv4/IPv6 fallback reasoning as the request path above.
        if (!isRetry && err.code === "ECONNREFUSED") {
          attemptUpgrade("::1", true);
          return;
        }
        console.error(
          `Proxy upgrade error for tunnel ${tunnelId}:`,
          err.message,
        );
        clientSocket.destroy();
      });
    };

    attemptUpgrade("127.0.0.1", false);
  });

  server.listen(proxyPort, "127.0.0.1", () => {
    console.log(
      `Proxy for tunnel ${tunnelId} listening on 127.0.0.1:${proxyPort}`,
    );
  });

  proxies.set(tunnelId, { server, tunnelId });
  return proxyPort;
}

export function stopProxy(tunnelId: string): void {
  const proxy = proxies.get(tunnelId);
  if (!proxy) return;
  proxy.server.close();
  proxies.delete(tunnelId);
}
