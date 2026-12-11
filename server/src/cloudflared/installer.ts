import {
  accessSync,
  chmodSync,
  constants,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
} from "fs";
import { homedir } from "os";
import { join } from "path";
import https from "https";

// ── Where cloudflared lives ────────────────────────────────────────────────
// Per-user data dir, NOT the install folder: it survives upgrades,
// uninstall/reinstall and clean reinstalls, so a new Beacon version finds
// the copy the previous one downloaded instead of fetching ~40 MB again.
//   Windows: %LOCALAPPDATA%\Beacon\bin
//   Linux:   $XDG_DATA_HOME/beacon/bin  (default ~/.local/share/beacon/bin)
// Lookup order: BEACON_BIN_DIR (set by the .deb's root-run bootstrap so the
// binary is shared by all users) -> per-user dir -> the old in-install
// location, which versions before this change used (so upgrading from them
// also reuses what they already downloaded).
const LEGACY_BIN_DIR = join(__dirname, "..", "bin");
const EXE_NAME = process.platform === "win32" ? "cloudflared.exe" : "cloudflared";

function userBinDir(): string | null {
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA;
    return base ? join(base, "Beacon", "bin") : null;
  }
  const base = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  return join(base, "beacon", "bin");
}

function searchDirs(): string[] {
  const dirs: string[] = [];
  if (process.env.BEACON_BIN_DIR) dirs.push(process.env.BEACON_BIN_DIR);
  const user = userBinDir();
  if (user) dirs.push(user);
  dirs.push(LEGACY_BIN_DIR);
  return dirs;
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

function findInstalled(): string | null {
  for (const dir of searchDirs()) {
    const candidate = join(dir, EXE_NAME);
    if (hasBinary(candidate)) return candidate;
  }
  return null;
}

/** First directory we can actually write to, in lookup order. */
function downloadTarget(): string {
  for (const dir of searchDirs()) {
    try {
      mkdirSync(dir, { recursive: true });
      accessSync(dir, constants.W_OK);
      return join(dir, EXE_NAME);
    } catch {
      // not writable (e.g. root-owned /opt/beacon) -- try the next one
    }
  }
  return join(LEGACY_BIN_DIR, EXE_NAME);
}

function downloadUrl(): string {
  const base = "https://github.com/cloudflare/cloudflared/releases/latest/download";
  if (process.platform === "win32") return `${base}/cloudflared-windows-amd64.exe`;
  const arch = ({ x64: "amd64", arm64: "arm64" } as Record<string, string>)[process.arch];
  if (!arch) throw new Error(`Unsupported architecture for cloudflared: ${process.arch}`);
  return `${base}/cloudflared-linux-${arch}`;
}

function notReady(platform: string): never {
  console.error(
    `cloudflared support for ${platform} isn't ready yet -- tunnels can't be started on this platform.`,
  );
  process.exit(1);
}

function ensureExecutable(path: string): void {
  if (process.platform === "win32") return;
  try {
    chmodSync(path, 0o755);
  } catch {
    // A root-installed copy we don't own: it already got its bit when it
    // was installed, and we can't change it anyway.
  }
}

// ── Download (atomic, with progress) ───────────────────────────────────────
// Writes to <path>.part and renames only once the whole file arrived. Writing
// straight to the final path meant any interrupted download left a 0-byte
// file there, and every later launch saw "exists" and skipped the download.
function download(
  path: string,
  url: string,
  onProgress: (percent: number | null) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    mkdirSync(join(path, ".."), { recursive: true });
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
          const total = Number(res.headers["content-length"]) || 0;
          let received = 0;
          let lastLogged = -1;
          res.on("data", (chunk: Buffer) => {
            received += chunk.length;
            if (!total) return;
            const percent = Math.floor((received / total) * 100);
            onProgress(percent);
            // Readable in the installer window: one line per 10%
            if (percent >= lastLogged + 10) {
              lastLogged = percent - (percent % 10);
              console.log(`cloudflared: ${percent}%`);
            }
          });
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

// ── Public API ─────────────────────────────────────────────────────────────

export interface CloudflaredStatus {
  state: "ready" | "downloading" | "error";
  /** 0-100 while downloading, when the server reported a size */
  percent: number | null;
  error: string | null;
}

let status: CloudflaredStatus = { state: "downloading", percent: null, error: null };
let setupPromise: Promise<string> | null = null;

export function getCloudflaredStatus(): CloudflaredStatus {
  return status;
}

export function getCloudflaredPath(): string {
  if (process.platform !== "win32" && process.platform !== "linux") {
    notReady(process.platform);
  }
  return findInstalled() ?? downloadTarget();
}

export function isCloudflaredInstalled(): boolean {
  if (process.platform !== "win32" && process.platform !== "linux") {
    notReady(process.platform);
  }
  return findInstalled() !== null;
}

/**
 * Makes sure cloudflared is available, downloading it only if no previous
 * install (current or legacy location) has one. Idempotent: concurrent
 * callers share one download, and a failed attempt can be retried by
 * calling again.
 */
export function startCloudflaredSetup(): Promise<string> {
  if (process.platform !== "win32" && process.platform !== "linux") {
    notReady(process.platform);
  }
  if (setupPromise) return setupPromise;

  const existing = findInstalled();
  if (existing) {
    ensureExecutable(existing);
    status = { state: "ready", percent: 100, error: null };
    return Promise.resolve(existing);
  }

  status = { state: "downloading", percent: 0, error: null };
  const target = downloadTarget();
  setupPromise = download(target, downloadUrl(), (percent) => {
    status = { state: "downloading", percent, error: null };
  })
    .then((path) => {
      ensureExecutable(path);
      status = { state: "ready", percent: 100, error: null };
      return path;
    })
    .catch((err: Error) => {
      status = { state: "error", percent: null, error: err.message };
      setupPromise = null; // allow a retry
      throw err;
    });
  return setupPromise;
}

/** Kept for bootstrap.ps1/.sh, which call this by name. */
export const ensureCloudflaredInstalled = startCloudflaredSetup;
