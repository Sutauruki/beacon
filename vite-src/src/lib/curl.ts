// Builds a cURL command (bash-style quoting) for a captured request.

// Headers curl sets itself, or that only describe the tunnel hop in front of the app.
const SKIP_EXACT = new Set(["host", "content-length", "connection", "keep-alive", "transfer-encoding", "accept-encoding", "cdn-loop"]);
const SKIP_PREFIX = ["cf-", "x-forwarded-"];

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildCurl(input: {
  method: string;
  url: string;
  headers: Record<string, string | string[]>;
  body: string | null;
}): string {
  const lines: string[] = [];
  const hasBody = input.body !== null && input.body !== "";
  const method = input.method.toUpperCase();

  lines.push(`curl ${method === "GET" && !hasBody ? "" : `-X ${method} `}${shellQuote(input.url)}`.replace("curl  ", "curl "));

  for (const [name, raw] of Object.entries(input.headers)) {
    const lower = name.toLowerCase();
    if (SKIP_EXACT.has(lower) || SKIP_PREFIX.some((p) => lower.startsWith(p))) continue;
    const value = Array.isArray(raw) ? raw.join(", ") : raw;
    lines.push(`-H ${shellQuote(`${name}: ${value}`)}`);
  }
  if (hasBody) lines.push(`--data-raw ${shellQuote(input.body as string)}`);

  return lines.join(" \\\n  ");
}

const SENSITIVE_NAME = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token)$/i;

/** Headers whose values are hidden until the user asks to see them (screen-sharing safety). */
export function isSensitiveHeader(name: string): boolean {
  return SENSITIVE_NAME.test(name) || /token|secret|password/i.test(name);
}
