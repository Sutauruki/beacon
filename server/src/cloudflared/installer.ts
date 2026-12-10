import {
  existsSync,
  mkdirSync,
  createWriteStream,
  chmodSync,
  renameSync,
  rmSync,
  statSync,
} from "fs";
import { join } from "path";
import https from "https";

const BIN_DIR = join(__dirname, "..", "bin");

function notReady(platform: string): never {
  console.error(
    `cloudflared support for ${platform} isn't ready yet -- tunnels can't be started on this platform.`,
  );
  process.exit(1);
}

// A real cloudflared build is ~30 MB; anything tiny is a failed/partial download.
const MIN_BINARY_BYTES = 1_000_000;

function hasBinary(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).size > MIN_BINARY_BYTES;
  } catch {
    return false;
  }
}

// Downloads to <path>.part and only renames into place once the whole file
// arrived. Writing straight to the final path meant any failed or interrupted
// download left a 0-byte file there, and every later launch saw "exists" and
// skipped the download -- permanently broken until the user deleted it.
function download(path: string, url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!existsSync(BIN_DIR)) mkdirSync(BIN_DIR, { recursive: true });

    console.log("cloudflared not found — downloading...");
    const tmpPath = `${path}.part`;

    const fail = (err: Error) => {
      rmSync(tmpPath, { force: true });
      reject(err);
    };

    const request = (u: string, redirects = 0) => {
      if (redirects > 5) return fail(new Error("Too many redirects"));
      https
        .get(u, (res) => {
          const status = res.statusCode ?? 0;
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
            res.resume();
            request(res.headers.location, redirects + 1);
            return;
          }
          if (status !== 200) {
            res.resume();
            fail(new Error(`Download failed: HTTP ${status}`));
            return;
          }
          const file = createWriteStream(tmpPath);
          file.on("error", fail);
          res.on("error", fail);
          res.pipe(file);
          file.on("finish", () => {
            file.close((closeErr) => {
              if (closeErr) return fail(closeErr);
              try {
                renameSync(tmpPath, path);
              } catch (err) {
                return fail(err as Error);
              }
              console.log("cloudflared downloaded to", path);
              resolve(path);
            });
          });
        })
        .on("error", fail);
    };
    request(url);
  });
}

// -- Windows --
const WIN_PATH = join(BIN_DIR, "cloudflared.exe");
const WIN_URL =
  "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe";

function ensureWin(): Promise<string> {
  if (hasBinary(WIN_PATH)) return Promise.resolve(WIN_PATH);
  return download(WIN_PATH, WIN_URL);
}

// -- Linux --
const LINUX_PATH = join(BIN_DIR, "cloudflared");
// Cloudflare ships plain, uncompressed binaries per-arch -- no .tar.gz to
// extract, same shape as the Windows download, just no .exe extension and
// (unlike Windows) it needs the executable bit set after download.
function linuxUrl(): string {
  const archMap: Record<string, string> = { x64: "amd64", arm64: "arm64" };
  const arch = archMap[process.arch];
  if (!arch)
    throw new Error(
      `Unsupported architecture for cloudflared: ${process.arch}`,
    );
  return `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${arch}`;
}

async function ensureLinux(): Promise<string> {
  if (!hasBinary(LINUX_PATH)) {
    await download(LINUX_PATH, linuxUrl());
  }
  // Always (re-)apply, not just after a fresh download -- covers a binary
  // left on disk without the executable bit (e.g. from earlier testing,
  // or a filesystem that doesn't preserve permissions on copy).
  chmodSync(LINUX_PATH, 0o755);
  return LINUX_PATH;
}

// -- Public API --

export function getCloudflaredPath(): string {
  if (process.platform === "win32") return WIN_PATH;
  if (process.platform === "linux") return LINUX_PATH;
  notReady(process.platform);
}

export function isCloudflaredInstalled(): boolean {
  if (process.platform === "win32") return hasBinary(WIN_PATH);
  if (process.platform === "linux") return hasBinary(LINUX_PATH);
  notReady(process.platform);
}

export function ensureCloudflaredInstalled(): Promise<string> {
  if (process.platform === "win32") return ensureWin();
  if (process.platform === "linux") return ensureLinux();
  notReady(process.platform);
}
