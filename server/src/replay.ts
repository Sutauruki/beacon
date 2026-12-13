import http from "http";

// Headers that describe one specific HTTP connection rather than the request
// itself: they must be recomputed for the new connection, not copied.
const CONNECTION_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  "proxy-authorization",
  "transfer-encoding",
  "content-length",
  "upgrade",
  "te",
  "trailer",
  "expect",
]);

export interface ReplayInput {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: string | null;
}

/**
 * Sends a stored request again, through the tunnel's own local proxy -- so it
 * is logged and shown like any other request. The `x-beacon-replay` header
 * lets the app on the other end tell it was a replay if it cares.
 */
export function replayThroughProxy(
  proxyPort: number,
  input: ReplayInput,
): Promise<{ statusCode: number; responseTimeMs: number }> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string | string[]> = {};
    for (const [name, value] of Object.entries(input.headers)) {
      if (value === undefined || CONNECTION_HEADERS.has(name.toLowerCase())) continue;
      headers[name] = value;
    }
    headers["x-beacon-replay"] = "1";

    const body = input.body === null ? null : Buffer.from(input.body, "utf8");
    if (body) headers["content-length"] = String(body.length);

    const started = Date.now();
    const req = http.request(
      { host: "127.0.0.1", port: proxyPort, method: input.method, path: input.path, headers },
      (res) => {
        res.resume(); // we only need the status; the proxy has already logged the details
        res.on("end", () =>
          resolve({ statusCode: res.statusCode ?? 0, responseTimeMs: Date.now() - started }),
        );
        res.on("error", reject);
      },
    );
    req.setTimeout(30_000, () => req.destroy(new Error("The app took too long to answer (30 s).")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}
