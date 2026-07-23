#!/usr/bin/env node
"use strict";

/**
 * Slim variant of copy-server-bundle.cjs for the lightweight installer.
 *
 * Skips copying node_modules (they're installed at install time by
 * bootstrap.ps1 via `npm install --production`). Everything else is
 * identical: dist/, drizzle/, and package.json go into runtime/server/.
 *
 * Called by `npm run build:frontend:slim` in vite-src/package.json.
 */

const fs = require("fs");
const path = require("path");

const REPO_ROOT = path.join(__dirname, "..", "..");
const SERVER_SRC = path.join(REPO_ROOT, "server");
const RUNTIME_SERVER = path.join(REPO_ROOT, "runtime", "server");

function fail(message) {
  console.error(`\n[copy-server-bundle-slim] ERROR: ${message}\n`);
  process.exit(1);
}

function copyRequiredDir(src, dest, hint) {
  if (!fs.existsSync(src)) {
    fail(`Expected "${src}" to exist but it doesn't.\n${hint}`);
  }
  fs.cpSync(src, dest, { recursive: true });
}

function main() {
  const distSrc = path.join(SERVER_SRC, "dist");
  const packageJsonSrc = path.join(SERVER_SRC, "package.json");
  const packageLockSrc = path.join(SERVER_SRC, "package-lock.json");
  const drizzleSrc = path.join(SERVER_SRC, "drizzle");

  if (!fs.existsSync(distSrc)) {
    fail(
      `server/dist not found.\n` +
        `The backend must be compiled before this script runs -- ` +
        `run "npm run build:backend" (or "npm run build", which does both) ` +
        `from the repo root, not "npm run build:frontend:slim" on its own.`,
    );
  }

  if (!fs.existsSync(packageJsonSrc)) {
    fail(`server/package.json not found at "${packageJsonSrc}".`);
  }

  if (!fs.existsSync(packageLockSrc)) {
    fail(
      `server/package-lock.json not found.\n` +
        `bootstrap.ps1 runs "npm ci --omit=dev" at install time, which ` +
        `requires a committed lockfile for reproducible installs. Run ` +
        `"npm install" in server/ and commit the resulting ` +
        `package-lock.json.`,
    );
  }

  if (!fs.existsSync(drizzleSrc)) {
    fail(
      `server/drizzle not found at "${drizzleSrc}".\n` +
        `client.ts calls migrate() against this folder at boot -- without ` +
        `it, a freshly packaged app's database has zero tables. Run ` +
        `"npx drizzle-kit generate" in server/ if migrations haven't been ` +
        `generated yet.`,
    );
  }

  if (fs.existsSync(RUNTIME_SERVER)) {
    fs.rmSync(RUNTIME_SERVER, { recursive: true, force: true });
  }
  fs.mkdirSync(RUNTIME_SERVER, { recursive: true });

  console.log("[copy-server-bundle-slim] Assembling runtime/server (slim) ...");

  copyRequiredDir(
    distSrc,
    path.join(RUNTIME_SERVER, "dist"),
    `Run "npm run build" in server/ to produce it.`,
  );
  copyRequiredDir(
    drizzleSrc,
    path.join(RUNTIME_SERVER, "drizzle"),
    `Run "npx drizzle-kit generate" in server/ to produce it.`,
  );
  fs.copyFileSync(packageJsonSrc, path.join(RUNTIME_SERVER, "package.json"));
  fs.copyFileSync(
    packageLockSrc,
    path.join(RUNTIME_SERVER, "package-lock.json"),
  );

  console.log(
    `[copy-server-bundle-slim] Done. runtime/server assembled without node_modules.`,
  );
}

main();
