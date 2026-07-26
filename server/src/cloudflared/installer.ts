import { existsSync, mkdirSync, createWriteStream, chmodSync } from "fs";
import { join } from "path";
import https from "https";

const BIN_DIR = join(__dirname, "..", "bin");

function notReady(platform: string): never {
  console.error(
    `cloudflared support for ${platform} isn't ready yet -- tunnels can't be started on this platform.`,
  );
  process.exit(1);
}

function download(path: string, url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!existsSync(BIN_DIR)) mkdirSync(BIN_DIR, { recursive: true });

    console.log("cloudflared not found — downloading...");
    const file = createWriteStream(path);
    const request = (u: string) => {
      https
        .get(u, (res) => {
          if (res.statusCode === 302 || res.statusCode === 301) {
            request(res.headers.location as string);
            return;
          }
          if (res.statusCode !== 200) {
            reject(new Error(`Download failed: HTTP ${res.statusCode}`));
            return;
          }
          res.pipe(file);
          file.on("finish", () => {
            file.close();
            console.log("cloudflared downloaded to", path);
            resolve(path);
          });
        })
        .on("error", reject);
    };
    request(url);
  });
}

// -- Windows --
const WIN_PATH = join(BIN_DIR, "cloudflared.exe");
const WIN_URL =
  "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe";

function ensureWin(): Promise<string> {
  if (existsSync(WIN_PATH)) return Promise.resolve(WIN_PATH);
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
  if (!existsSync(LINUX_PATH)) {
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
  if (process.platform === "win32") return existsSync(WIN_PATH);
  if (process.platform === "linux") return existsSync(LINUX_PATH);
  notReady(process.platform);
}

export function ensureCloudflaredInstalled(): Promise<string> {
  if (process.platform === "win32") return ensureWin();
  if (process.platform === "linux") return ensureLinux();
  notReady(process.platform);
}
