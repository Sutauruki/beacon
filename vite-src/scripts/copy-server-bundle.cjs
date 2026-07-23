#!/usr/bin/env node
"use strict";

/**
 * Assembles ./runtime/server -- the compiled backend, its node_modules, and
 * package.json -- as plain files sitting OUTSIDE vite-src/dist.
 *
 * Why outside vite-src/dist: that folder is `resourcesPath` in
 * neutralino.config.json, and `neu build` packs everything under
 * resourcesPath into a single resources.neu archive. A packed node.exe or
 * a packed native .node binding (better-sqlite3) can't be spawned or
 * loaded at runtime -- it has to exist as a real file on disk.
 *
 * ./runtime ships instead via neutralino.config.json's cli.copyItems,
 * which copies files/folders directly into the final build output next to
 * the exe, bypassing resources.neu entirely.
 *
 * This runs as the last step of `npm run build:frontend`
 * (tsc -b && vite build && node scripts/copy-server-bundle.cjs), by which
 * point `npm run build:backend` has already produced server/dist.
 */

const fs = require("fs");
const path = require("path");

const REPO_ROOT = path.join(__dirname, "..", "..");
const SERVER_SRC = path.join(REPO_ROOT, "server");
const RUNTIME_SERVER = path.join(REPO_ROOT, "runtime", "server");

function fail(message) {
  console.error(`\n[copy-server-bundle] ERROR: ${message}\n`);
  process.exit(1);
}

function copyRequiredDir(src, dest, hint) {
  if (!fs.existsSync(src)) {
    fail(`Expected "${src}" to exist but it doesn't.\n${hint}`);
  }
  fs.cpSync(src, dest, { recursive: true });
}

function dirSizeMB(dirPath) {
  let total = 0;
  const walk = (p) => {
    for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
      const full = path.join(p, entry.name);
      if (entry.isDirectory()) walk(full);
      else total += fs.statSync(full).size;
    }
  };
  walk(dirPath);
  return (total / 1024 / 1024).toFixed(1);
}

function main() {
  const distSrc = path.join(SERVER_SRC, "dist");
  const nodeModulesSrc = path.join(SERVER_SRC, "node_modules");
  const packageJsonSrc = path.join(SERVER_SRC, "package.json");
  const drizzleSrc = path.join(SERVER_SRC, "drizzle");

  if (!fs.existsSync(distSrc)) {
    fail(
      `server/dist not found.\n` +
        `The backend must be compiled before this script runs -- ` +
        `run "npm run build:backend" (or "npm run build", which does both) ` +
        `from the repo root, not "npm run build:frontend" on its own.`,
    );
  }

  if (!fs.existsSync(nodeModulesSrc)) {
    fail(
      `server/node_modules not found.\n` +
        `Run "npm install" in server/ first. Native modules like ` +
        `better-sqlite3 must ship as real prebuilt files -- they can't be ` +
        `installed at runtime on a machine without Node or npm.`,
    );
  }

  if (!fs.existsSync(packageJsonSrc)) {
    fail(`server/package.json not found at "${packageJsonSrc}".`);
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

  // Start clean so files removed from a previous build never linger and
  // silently ship in the next one.
  if (fs.existsSync(RUNTIME_SERVER)) {
    fs.rmSync(RUNTIME_SERVER, { recursive: true, force: true });
  }
  fs.mkdirSync(RUNTIME_SERVER, { recursive: true });

  console.log("[copy-server-bundle] Assembling runtime/server ...");

  copyRequiredDir(
    distSrc,
    path.join(RUNTIME_SERVER, "dist"),
    `Run "npm run build" in server/ to produce it.`,
  );
  copyRequiredDir(
    nodeModulesSrc,
    path.join(RUNTIME_SERVER, "node_modules"),
    `Run "npm install" in server/ to produce it.`,
  );
  copyRequiredDir(
    drizzleSrc,
    path.join(RUNTIME_SERVER, "drizzle"),
    `Run "npx drizzle-kit generate" in server/ to produce it.`,
  );
  fs.copyFileSync(packageJsonSrc, path.join(RUNTIME_SERVER, "package.json"));

  console.log(
    `[copy-server-bundle] Done. runtime/server/node_modules is ` +
      `${dirSizeMB(path.join(RUNTIME_SERVER, "node_modules"))} MB.`,
  );
  console.log(
    `[copy-server-bundle] runtime/server is ready. Still missing from ` +
      `./runtime: the portable node/ binary (setup-node-runtime.ps1/.sh) ` +
      `and the launcher (Beacon.ps1/Beacon.bat rework, next up).`,
  );
}

main();
