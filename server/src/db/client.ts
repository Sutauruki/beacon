import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { join } from "path";
import * as schema from "./schema";

// Same reasoning as the cloudflared binary path — anchor to this file's
// location so the DB is found consistently regardless of how/where the
// server process was launched.
const DB_PATH = join(__dirname, "..", "..", "beacon.db");

const sqlite = new Database(DB_PATH);
sqlite.pragma("journal_mode = WAL"); // better for concurrent read/write, standard for local-first apps

export const db = drizzle(sqlite, { schema });
export * from "./schema";
