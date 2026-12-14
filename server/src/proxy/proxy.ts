import http from "http";
import net from "net";
import geoip from "geoip-lite";
import { db, requestDetails, trafficLogs } from "../db/client";
import { BodyCapture, toStoredBody } from "./capture";
import { broadcast } from "../ws/broadcaster";

interface RunningProxy {
  server: http.Server;
  tunnelId: string;
  port: number;
}

const proxies = new Map<string, RunningProxy>();

const LOOPBACK_HOSTS = ["127.0.0.1", "::1"];

function canConnect(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    const done = (ok: boolean) => {
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(1000, () => done(false));
    sock.once("connect", () => done(true));
    sock.once("error", () => done(false));
  });
}

export async function startProxy(
  tunnelId: string,
  localPort: number,
): Promise<number> {
  // Local apps may bind IPv4-only or IPv6-only (Vite on newer Node often
  // binds ::1). Probe once, remember the answer, and forget it if the app
  // later refuses connections (e.g. it was restarted on the other family).
  // Probing *before* sending anything means the request body is never
  // consumed by a failed first attempt -- the old connect-then-retry path
  // silently dropped POST/PUT bodies on the IPv6 retry.
  let upstreamHost: string | null = null;
  const resolveUpstreamHost = async (): Promise<string | null> => {
    if (upstreamHost) return upstreamHost;
    for (const host of LOOPBACK_HOSTS) {
      if (await canConnect(host, localPort)) {
        upstreamHost = host;
        return host;
      }
    }
    return null;
  };

  const server = http.createServer(async (clientReq, clientRes) => {
    const startTime = Date.now();
    const requestCapture = new BodyCapture();
    const responseCapture = new BodyCapture();

    // Visitor's connection resetting mid-request (ECONNRESET etc.) is
    // normal over a tunnel -- without this handler it's an unhandled
    // 'error' event, which crashes the whole process, not just this request.
    clientReq.on("error", (err: NodeJS.ErrnoException) => {
      console.error(
        `Client request error for tunnel ${tunnelId}:`,
        err.message,
      );
    });

    const host = await resolveUpstreamHost();
    if (!host) {
      clientRes.writeHead(502);
      clientRes.end("Bad Gateway — local app unreachable");
      return;
    }

    {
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

          // Count bytes instead of collecting chunks -- buffering whole
          // responses just to read their length ate memory on big downloads.
          let bytesTransferred = 0;
          proxyRes.on("data", (chunk: Buffer) => {
            bytesTransferred += chunk.length;
            responseCapture.add(chunk);
          });
          proxyRes.on("error", () => clientRes.destroy());
          proxyRes.pipe(clientRes);

          proxyRes.on("end", () => {
            const responseTimeMs = Date.now() - startTime;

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

            const reqBody = toStoredBody(
              requestCapture,
              clientReq.headers["content-type"],
              clientReq.headers["content-encoding"],
            );
            const resBody = toStoredBody(
              responseCapture,
              proxyRes.headers["content-type"],
              proxyRes.headers["content-encoding"],
            );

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
              .then(async ([log]) => {
                try {
                  await db.insert(requestDetails).values({
                    logId: log.id,
                    requestHeaders: JSON.stringify(clientReq.headers),
                    requestBody: reqBody.text,
                    requestBodySize: reqBody.size,
                    requestBodyTruncated: reqBody.truncated,
                    responseHeaders: JSON.stringify(proxyRes.headers),
                    responseBody: resBody.text,
                    responseBodySize: resBody.size,
                    responseBodyTruncated: resBody.truncated,
                  });
                } catch (err) {
                  // The request is still logged; it just won't have details.
                  console.error("Failed to store request details:", err);
                }
                broadcast({ type: "log", tunnelId, log });
              })
              .catch((err) => console.error("Failed to log request:", err));
          });
        },
      );

      proxyReq.on("error", (err: NodeJS.ErrnoException) => {
        if (err.code === "ECONNREFUSED") upstreamHost = null; // re-probe next time
        console.error(`Proxy error for tunnel ${tunnelId}:`, err.message);
        if (clientRes.headersSent) {
          clientRes.destroy(); // too late for a 502 -- headers already went out
          return;
        }
        clientRes.writeHead(502);
        clientRes.end("Bad Gateway — local app unreachable");
      });

      // Attached here, at the same moment the body starts flowing: a 'data'
      // listener added earlier (before the upstream probe above) would switch
      // the stream on and the first chunks would be lost.
      clientReq.on("data", (chunk: Buffer) => requestCapture.add(chunk));
      clientReq.pipe(proxyReq);
    }
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    // Without this handler, an unhandled 'error' event on a Node server
    // crashes the entire process — this is what took down the whole app
    // when a leaked proxy from a failed tunnel left the port occupied.
    console.error(`Proxy server error for tunnel ${tunnelId}:`, err.message);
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

    resolveUpstreamHost().then((host) => {
      if (!host) {
        clientSocket.destroy();
        return;
      }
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
        if (err.code === "ECONNREFUSED") upstreamHost = null;
        console.error(
          `Proxy upgrade error for tunnel ${tunnelId}:`,
          err.message,
        );
        clientSocket.destroy();
      });
    });
  });

  // Port 0 = let the OS pick a free port. The old localPort + 10000 scheme
  // collided when two tunnels shared a port and overflowed past 65535 for
  // local ports above 55535.
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const proxyPort = (server.address() as net.AddressInfo).port;
  console.log(
    `Proxy for tunnel ${tunnelId} listening on 127.0.0.1:${proxyPort}`,
  );

  proxies.set(tunnelId, { server, tunnelId, port: proxyPort });
  return proxyPort;
}

/** Port of a running tunnel's local proxy (used to replay requests through it). */
export function getProxyPort(tunnelId: string): number | undefined {
  return proxies.get(tunnelId)?.port;
}

export function stopProxy(tunnelId: string): void {
  const proxy = proxies.get(tunnelId);
  if (!proxy) return;
  proxy.server.close();
  proxies.delete(tunnelId);
}
