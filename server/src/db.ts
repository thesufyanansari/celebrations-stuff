import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema.js";

export type Db = MySql2Database<typeof schema>;

let pool: mysql.Pool | null = null;
let db: Db | null = null;

/** Build a mysql2 pool from DATABASE_URL, or DB_HOST/DB_USER/DB_PASSWORD/DB_NAME. */
export function getPool(): mysql.Pool {
  if (pool) return pool;
  const url = process.env.DATABASE_URL;
  if (url) {
    // mysql2/promise createPool() takes an options object, not a URL string
    // (a bare string yields the callback-style pool). Parse it ourselves.
    const u = new URL(url);
    pool = mysql.createPool({
      host: u.hostname || "127.0.0.1",
      port: Number(u.port || 3306),
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: decodeURIComponent(u.pathname.replace(/^\//, "")),
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10_000,
      timezone: 'Z',
    });
  } else {
    pool = mysql.createPool({
      host: process.env.DB_HOST ?? "127.0.0.1",
      port: Number(process.env.DB_PORT ?? 3306),
      user: process.env.DB_USER ?? "root",
      password: process.env.DB_PASSWORD ?? "",
      database: process.env.DB_NAME ?? "celebrations_stuff",
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      // Reconnect handling: mysql2 pool replaces dead connections on next
      // checkout; enable keep-alive so idle Hostinger connections survive.
      enableKeepAlive: true,
      keepAliveInitialDelay: 10_000,
    });
  }
  // Note: do NOT attach a pool.on("connection") handler that issues a query
  // on the raw connection — the callback-style query races with pooled
  // queries on the same connection and swallows them (mysql2 emits the
  // ".then()/.catch() on a query that is not a promise" warning and the
  // awaited query never resolves). Timezone is set via the `timezone`
  // pool option instead ('Z' = UTC).
  return pool;
}

export function getDb(): Db {
  if (!db) db = drizzle(getPool(), { schema, mode: "default" });
  return db;
}

/** Close the pool (graceful shutdown / scripts). */
export async function closeDb(): Promise<void> {
  if (pool) {
    const p = pool;
    pool = null;
    db = null;
    await p.end();
  }
}
