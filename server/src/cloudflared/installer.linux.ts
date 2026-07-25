// Linux cloudflared support isn't implemented yet. This stub keeps the same
// exported interface as installer.win.ts so manager.ts never needs to know
// which platform it's running on -- it just imports "./cloudflared/installer"
// and gets whichever file select-cloudflared-installer.cjs copied there for
// this build (see server/scripts/select-cloudflared-installer.cjs).
//
// Rather than let a missing feature surface as an unhandled promise
// rejection or a confusing downstream error, every entry point here fails
// loudly with one clear message and ends the process immediately.

function notReady(): never {
  console.error(
    "cloudflared support for Linux isn't ready yet -- tunnels can't be started on this platform.",
  );
  process.exit(1);
}

export function getCloudflaredPath(): string {
  notReady();
}

export function isCloudflaredInstalled(): boolean {
  notReady();
}

export function ensureCloudflaredInstalled(): Promise<string> {
  notReady();
}
