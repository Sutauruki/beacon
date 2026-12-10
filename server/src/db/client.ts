import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { existsSync, mkdirSync } from "fs";
import { homedir } from "os";
import { dirname, join } from "path";
import * as schema from "./schema";

// Same reasoning as the cloudflared binary path — anchor to this file's
// location so the DB is found consistently regardless of how/where the
// server process was launched.
//
// Packaged layout (this file compiles to runtime/server/dist/db/client.js,
// shipped beside the exe via cli.copyItems):
//   <dist>/beacon/runtime/node/node(.exe)  <- only exists once packaged
//   <dist>/beacon/runtime/server/dist/db/client.js  (this file)
//   <dist>/beacon/runtime/server/drizzle  <- migration SQL, ships with the app
//   <dist>/beacon/data/beacon.db          <- kept OUTSIDE runtime/ on purpose,
//                                             so `-Clean` rebuilds / app
//                                             updates never touch user data
//
// Dev layout (tsx watch, no runtime/ folder exists):
//   server/src/db/client.ts (this file) -> server/beacon.db, server/drizzle
const packagedNodeDir = join(__dirname, "..", "..", "..", "node");
// Windows ships node.exe, Linux/macOS ship a plain "node" binary -- check
// for either so packaged-vs-dev detection works on every platform.
// The official Node tarballs unpack to <dir>/bin/node, so that's the path
// the Linux/macOS bootstrap actually produces -- checking only <dir>/node
// (which never exists there) made packaged Linux builds think they were dev.
const isPackaged =
  existsSync(join(packagedNodeDir, "node.exe")) ||
  existsSync(join(packagedNodeDir, "bin", "node")) ||
  existsSync(join(packagedNodeDir, "node"));

// Windows keeps data beside the install (<install>/data). On Linux/macOS the
// install lives in root-owned /opt/beacon, which a normal user can't write
// to, so packaged builds use the per-user XDG data dir instead (this is
// also what the .deb's postinst/prerm scripts already assume).
const userDataDir =
  process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");

const DB_PATH = isPackaged
  ? process.platform === "win32"
    ? join(__dirname, "..", "..", "..", "..", "data", "beacon.db")
    : join(userDataDir, "beacon", "beacon.db")
  : join(__dirname, "..", "..", "beacon.db");

// Unlike DB_PATH, this is the same relative depth in both layouts: the
// migrations folder ships alongside dist/ either way (server/drizzle in
// dev, runtime/server/drizzle once packaged) -- it's a versioned app
// asset, not user data, so it doesn't need to live outside runtime/.
const MIGRATIONS_FOLDER = join(__dirname, "..", "..", "drizzle");

const dbDir = dirname(DB_PATH);
if (!existsSync(dbDir)) {
  mkdirSync(dbDir, { recursive: true });
}

const sqlite = new Database(DB_PATH);
sqlite.pragma("journal_mode = WAL"); // better for concurrent read/write, standard for local-first apps

export const db = drizzle(sqlite, { schema });

// Previously applied by hand via `drizzle-kit push` during dev -- that
// never happens on an end user's machine, so a freshly packaged app's
// brand new beacon.db had zero tables ("no such table: tunnels"). Running
// migrate() here is idempotent (tracked in __drizzle_migrations), so it's
// safe to run on every boot, in dev and packaged alike, and Taiwo gets
// automatic schema upgrades on future releases for free.
if (!existsSync(MIGRATIONS_FOLDER)) {
  throw new Error(
    `Migrations folder not found at ${MIGRATIONS_FOLDER}. ` +
      `In packaged builds, copy-server-bundle.cjs must copy server/drizzle ` +
      `into runtime/server/drizzle.`,
  );
}
migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

export * from "./schema";
