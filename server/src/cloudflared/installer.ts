import { existsSync, mkdirSync, createWriteStream } from "fs";
import { join } from "path";
import https from "https";

// Where Beacon keeps its own copy of cloudflared — never touches system PATH.
// Located relative to this file (not process.cwd()) so it works no matter
// where the server process is launched from — e.g. spawned by Neutralino
// with a different working directory than a manual `npx tsx` run.
const BIN_DIR = join(__dirname, "..", "bin");
const CLOUDFLARED_PATH = join(BIN_DIR, "cloudflared.exe"); // Windows-specific for now

const DOWNLOAD_URL =
  "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe";

export function getCloudflaredPath(): string {
  return CLOUDFLARED_PATH;
}

export function isCloudflaredInstalled(): boolean {
  return existsSync(CLOUDFLARED_PATH);
}

export function ensureCloudflaredInstalled(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (isCloudflaredInstalled()) {
      resolve(CLOUDFLARED_PATH);
      return;
    }

    if (!existsSync(BIN_DIR)) {
      mkdirSync(BIN_DIR, { recursive: true });
    }

    console.log("cloudflared not found — downloading...");
    const file = createWriteStream(CLOUDFLARED_PATH);

    const request = (url: string) => {
      https
        .get(url, (res) => {
          // GitHub release downloads redirect — follow it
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
            console.log("cloudflared downloaded to", CLOUDFLARED_PATH);
            resolve(CLOUDFLARED_PATH);
          });
        })
        .on("error", reject);
    };

    request(DOWNLOAD_URL);
  });
}
