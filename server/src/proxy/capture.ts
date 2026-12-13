import zlib from "zlib";

// What gets stored about a request that went through a tunnel. Kept small on
// purpose: this lives in the local database for 48 hours, and a dev tool that
// quietly stored every image and bundle would balloon it.
export const BODY_CAP_BYTES = 64 * 1024;
const DECODED_CAP_BYTES = 512 * 1024; // guard against compressed bodies that explode

/** Collects up to `cap` bytes of a stream while counting all of it. */
export class BodyCapture {
  private chunks: Buffer[] = [];
  private kept = 0;
  total = 0;

  constructor(private readonly cap: number = BODY_CAP_BYTES) {}

  add(chunk: Buffer): void {
    this.total += chunk.length;
    if (this.kept >= this.cap) return;
    const room = this.cap - this.kept;
    const part = chunk.length > room ? chunk.subarray(0, room) : chunk;
    this.chunks.push(part);
    this.kept += part.length;
  }

  get truncated(): boolean {
    return this.total > this.cap;
  }

  buffer(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

function headerValue(h: string | string[] | undefined): string {
  return (Array.isArray(h) ? h[0] : h) ?? "";
}

/** JSON, forms, XML, HTML, plain text and friends -- things worth showing as text. */
export function isTextual(contentType: string | undefined): boolean {
  const ct = (contentType ?? "").toLowerCase();
  if (!ct) return false;
  if (ct.startsWith("text/")) return !ct.startsWith("text/css") && !ct.startsWith("text/javascript");
  return (
    ct.includes("json") ||
    ct.includes("xml") ||
    ct.includes("x-www-form-urlencoded") ||
    ct.includes("graphql") ||
    ct.includes("yaml")
  );
}

/** Decompress a (possibly cut-off) body for display. Returns null if it can't be read. */
function decode(body: Buffer, encoding: string): Buffer | null {
  const enc = encoding.toLowerCase().trim();
  if (!enc || enc === "identity") return body;
  const opts = { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: DECODED_CAP_BYTES };
  try {
    if (enc === "gzip" || enc === "x-gzip") return zlib.gunzipSync(body, opts);
    if (enc === "deflate") {
      try {
        return zlib.inflateSync(body, opts);
      } catch {
        return zlib.inflateRawSync(body, opts);
      }
    }
    if (enc === "br") return zlib.brotliDecompressSync(body, { maxOutputLength: DECODED_CAP_BYTES });
  } catch {
    return null;
  }
  return null; // zstd and anything else we can't read
}

export interface StoredBody {
  text: string | null; // null = not stored
  size: number; // real size on the wire, in bytes
  truncated: boolean;
}

/** Turns a capture into what we store: text for textual content, else just the size. */
export function toStoredBody(
  capture: BodyCapture,
  contentType: string | string[] | undefined,
  contentEncoding?: string | string[] | undefined,
): StoredBody {
  const size = capture.total;
  if (size === 0) return { text: null, size: 0, truncated: false };
  if (!isTextual(headerValue(contentType))) return { text: null, size, truncated: capture.truncated };

  const decoded = decode(capture.buffer(), headerValue(contentEncoding));
  if (!decoded) return { text: null, size, truncated: capture.truncated };
  const truncated = capture.truncated || decoded.length >= DECODED_CAP_BYTES;
  return { text: decoded.toString("utf8"), size, truncated };
}
