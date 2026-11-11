/**
 * db-migrate — run drizzle/0001*.sql + 0002*.sql in order via mysql2.
 * Tracks applied files in a `__migrations` table so re-runs are no-ops.
 * Usage: DATABASE_URL=... npm run db:migrate
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getPool, closeDb } from "../server/src/db.js";
import { log } from "../server/src/lib.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Migrations live in backend/drizzle. From source (scripts/) that is
// ../drizzle; from the build (dist/scripts/) it is ../../drizzle.
const MIGRATIONS_DIR = [
  path.resolve(__dirname, "../drizzle"),
  path.resolve(__dirname, "../../drizzle"),
].find((p) => fs.existsSync(p)) ?? path.resolve(__dirname, "../drizzle");

async function main(): Promise<void> {
  const pool = getPool();
  await pool.query(
    "CREATE TABLE IF NOT EXISTS `__migrations` (`id` INT NOT NULL AUTO_INCREMENT, `name` VARCHAR(255) NOT NULL, `applied_at` DATETIME NOT NULL, PRIMARY KEY (`id`), UNIQUE KEY `__migrations_name_unique` (`name`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
  );
  const appliedRows = (await pool.query("SELECT `name` FROM `__migrations`"))[0] as { name: string }[];
  const applied = new Set(appliedRows.map((r) => r.name));
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d+.*\.sql$/.test(f)).sort();
  for (const file of files) {
    if (applied.has(file)) {
      log("info", "migration already applied", { file });
      continue;
    }
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    // Split on statement boundaries the way the files are written
    // (each statement ends with `;` at line end; no `;` inside strings
    // except in the tagline/disclosure defaults, which contain none).
    const statements = sql
      .split(/;\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const stmt of statements) await conn.query(stmt);
      await conn.query("INSERT INTO `__migrations` (`name`, `applied_at`) VALUES (?, NOW())", [file]);
      await conn.commit();
      log("info", "migration applied", { file, statements: statements.length });
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }
  log("info", "db:migrate done", { files: files.length });
  await closeDb();
}

main().catch(async (e) => {
  log("error", "db:migrate failed", { error: String(e) });
  await closeDb();
  process.exit(1);
});
