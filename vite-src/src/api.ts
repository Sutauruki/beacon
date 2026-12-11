export const API_BASE = "http://localhost:4000";
// Derived, not a second hardcoded literal -- ws:// instead of http://, same host:port.
export const WS_BASE = API_BASE.replace(/^http/, "ws");

export interface Tunnel {
  id: string;
  name: string;
  localPort: number;
  protocol: string;
  customHostname: string | null;
  publicUrl: string | null;
  status: "starting" | "live" | "stopped" | "down";
  createdAt: string;
  stoppedAt: string | null;
}

export interface TrafficLog {
  id: number;
  tunnelId: string;
  timestamp: string;
  method: string;
  path: string;
  statusCode: number;
  responseTimeMs: number;
  visitorIp: string | null;
  visitorCountry: string | null;
  bytesTransferred: number;
}

export interface CloudflaredStatus {
  state: "ready" | "downloading" | "error";
  percent: number | null;
  error: string | null;
}

export async function fetchStatus(): Promise<CloudflaredStatus> {
  const res = await fetch(`${API_BASE}/status`);
  if (!res.ok) throw new Error("Failed to fetch status");
  return (await res.json()).cloudflared;
}

export async function fetchTunnelSnapshot(id: string): Promise<TrafficLog[]> {
  const res = await fetch(`${API_BASE}/tunnels/${id}/snapshot`);
  if (!res.ok) throw new Error("Failed to fetch snapshot");
  return res.json();
}

export async function fetchTunnel(id: string): Promise<Tunnel> {
  const res = await fetch(`${API_BASE}/tunnels/${id}`);
  if (!res.ok) throw new Error("Failed to fetch tunnel");
  return res.json();
}

export async function fetchTunnelLogs(
  id: string,
  limit = 50,
): Promise<TrafficLog[]> {
  const res = await fetch(`${API_BASE}/tunnels/${id}/logs?limit=${limit}`);
  if (!res.ok) throw new Error("Failed to fetch logs");
  return res.json();
}

export async function fetchTunnels(): Promise<Tunnel[]> {
  const res = await fetch(`${API_BASE}/tunnels`);
  if (!res.ok) throw new Error("Failed to fetch tunnels");
  return res.json();
}

// The server answers failures with { error: "..." } -- show that, not a
// generic message, so "port must be between 1 and 65535" actually reaches the user.
async function errorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    if (body && typeof body.error === "string") return body.error;
  } catch {
    // not JSON -- fall through
  }
  return fallback;
}

export async function createTunnel(port: number): Promise<Tunnel> {
  const res = await fetch(`${API_BASE}/tunnels`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ port }),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Couldn't start the tunnel"));
  return res.json();
}

export async function stopTunnel(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/tunnels/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error(await errorMessage(res, "Couldn't stop the tunnel"));
}
