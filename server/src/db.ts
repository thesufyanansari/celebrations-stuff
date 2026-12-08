import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema.js";

export type Db = MySql2Database<typeof schema>;

let pool: mysql.Pool | null = null;
let db: Db | null = null;

export type DbConfigSummary = {
  source: "DATABASE_URL" | "DB_ENV";
  host: string;
  port: number;
  hasUser: boolean;
  hasPassword: boolean;
  hasDatabase: boolean;
};

type ResolvedDbConfig = {
  summary: DbConfigSummary;
  poolOptions: mysql.PoolOptions;
};

function resolveDbConfig(): ResolvedDbConfig {
  const rawUrl = process.env.DATABASE_URL?.trim();
  if (rawUrl) {
    // mysql2/promise createPool() takes an options object, not a URL string
    // (a bare string yields the callback-style pool). Parse it ourselves.
    // DATABASE_URL always takes precedence over fallback DB_* variables.
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      // Throw without the raw URL or TypeError.input so credentials cannot leak into logs.
      throw new Error("Invalid DATABASE_URL format");
    }
    const host = parsed.hostname.replace(/^\[|\]$/g, "") || "127.0.0.1";
    const parsedPort = Number(parsed.port);
    const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3306;
    const user = decodeURIComponent(parsed.username);
    const password = decodeURIComponent(parsed.password);
    const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
    return {
      summary: {
        source: "DATABASE_URL",
        host,
        port,
        hasUser: Boolean(user),
        hasPassword: password.length > 0,
        hasDatabase: Boolean(database),
      },
      poolOptions: {
        host,
        port,
        user,
        password,
        database,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0,
        enableKeepAlive: true,
        keepAliveInitialDelay: 10_000,
        timezone: "Z",
      },
    };
  }

  const host = process.env.DB_HOST?.trim() || "127.0.0.1";
  const parsedPort = Number(process.env.DB_PORT);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3306;
  const user = process.env.DB_USER?.trim() || "root";
  const password = process.env.DB_PASSWORD ?? "";
  const database = process.env.DB_NAME?.trim() || "celebrations_stuff";
  return {
    summary: {
      source: "DB_ENV",
      host,
      port,
      hasUser: Boolean(user),
      hasPassword: password.length > 0,
      hasDatabase: Boolean(database),
    },
    poolOptions: {
      host,
      port,
      user,
      password,
      database,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      // Reconnect handling: mysql2 pool replaces dead connections on next
      // checkout; enable keep-alive so idle Hostinger connections survive.
      enableKeepAlive: true,
      keepAliveInitialDelay: 10_000,
      timezone: "Z",
    },
  };
}

/** Non-sensitive DB connection metadata for safe server-side diagnostic logging. */
export function getDbConfigSummary(): DbConfigSummary {
  return resolveDbConfig().summary;
}

/** Build a mysql2 pool from DATABASE_URL (preferred), or DB_HOST/DB_USER/DB_PASSWORD/DB_NAME. */
export function getPool(): mysql.Pool {
  if (pool) return pool;
  const { poolOptions } = resolveDbConfig();
  pool = mysql.createPool(poolOptions);
  // Note: do NOT attach a pool.on("connection") handler that issues a query
  // on the raw connection — the callback-style query races with pooled
  // queries on the same connection and swallows them (mysql2 emits the
  // ".then()/.catch() on a query that is not a promise" warning and the
  // awaited query never resolves). Timezone is set via the `timezone`
  // pool option instead ('Z' = UTC).
  return pool;
}

export type DbConnectivityResult =
  | { ok: true; summary: DbConfigSummary }
  | { ok: false; summary: DbConfigSummary | null; error: unknown };

/** Run a lightweight SELECT 1 probe and pre-warm concurrent pool connections at startup. */
export async function verifyDbConnection(): Promise<DbConnectivityResult> {
  let summary: DbConfigSummary | null = null;
  try {
    summary = getDbConfigSummary();
    await getPool().query("SELECT 1");
    // Pre-warm concurrent connections so the first uncached request with parallel queries skips cold TCP/TLS setup.
    await Promise.all(Array.from({ length: 3 }, () => getPool().query("SELECT 1"))).catch(() => {});
    return { ok: true, summary };
  } catch (error) {
    return { ok: false, summary, error };
  }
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
