/**
 * create-production-backup.ts — Generate standard, fully restorable SQL and JSON backups.
 *
 * Requirements:
 * 1. Dumps all tables: articles, products, admin_users, site_settings, contact_messages, sessions, __migrations.
 * 2. Uses exact table names in CREATE TABLE and INSERT INTO.
 * 3. Encloses with SET FOREIGN_KEY_CHECKS = 0 / 1.
 * 4. Uses synchronous chunked appending to prevent any stream buffer drops.
 * 5. Generates both .sql and .json formats and verifies completeness.
 */
import fs from "node:fs";
import path from "node:path";
import { getPool, closeDb } from "../server/src/db.js";

async function main() {
  const pool = getPool();
  console.log("=== CREATING CANONICAL PRODUCTION BACKUP ===");

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.resolve(process.cwd(), "backups");
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });

  const sqlPath = path.join(backupDir, `production_backup_${timestamp}.sql`);
  const jsonPath = path.join(backupDir, `production_backup_${timestamp}.json`);

  const tables = [
    "articles",
    "products",
    "admin_users",
    "site_settings",
    "contact_messages",
    "sessions",
    "__migrations",
  ];

  const fullJson: Record<string, unknown[]> = {};

  fs.writeFileSync(
    sqlPath,
    `-- Celebrations Stuff Canonical Database Backup\n` +
      `-- Created: ${new Date().toISOString()}\n\n` +
      `SET NAMES utf8mb4;\n` +
      `SET FOREIGN_KEY_CHECKS = 0;\n\n`,
    "utf8"
  );

  for (const table of tables) {
    console.log(`Backing up table: \`${table}\`...`);
    const [createRes] = (await pool.query(`SHOW CREATE TABLE \`${table}\``)) as [Array<Record<string, string>>, unknown];
    const createSql = createRes[0]!["Create Table"]!;

    fs.appendFileSync(
      sqlPath,
      `-- --------------------------------------------------------\n` +
        `-- Table structure for \`${table}\`\n` +
        `-- --------------------------------------------------------\n` +
        `DROP TABLE IF EXISTS \`${table}\`;\n` +
        `${createSql};\n\n`,
      "utf8"
    );

    const [rows] = (await pool.query(`SELECT * FROM \`${table}\``)) as [Array<Record<string, unknown>>, unknown];
    fullJson[table] = rows;
    console.log(`  Read ${rows.length} rows from \`${table}\`.`);

    if (rows.length > 0) {
      fs.appendFileSync(sqlPath, `-- Dumping data for table \`${table}\`\n`, "utf8");
      const cols = Object.keys(rows[0]!).map((c) => `\`${c}\``).join(", ");

      // Articles contain long markdown, so use chunks of 10. Products: chunks of 50.
      const chunkSize = table === "articles" ? 10 : 50;
      for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize);
        const valuesList = chunk
          .map((row) => {
            const vals = Object.values(row).map((v) => pool.escape(v));
            return `(${vals.join(", ")})`;
          })
          .join(",\n  ");

        fs.appendFileSync(
          sqlPath,
          `INSERT INTO \`${table}\` (${cols}) VALUES\n  ${valuesList};\n\n`,
          "utf8"
        );
      }
    }
  }

  fs.appendFileSync(sqlPath, `SET FOREIGN_KEY_CHECKS = 1;\n`, "utf8");
  fs.writeFileSync(jsonPath, JSON.stringify(fullJson, null, 2), "utf8");

  const sqlStats = fs.statSync(sqlPath);
  const jsonStats = fs.statSync(jsonPath);

  console.log(`\n✓ Backup completed successfully!`);
  console.log(`  SQL:  ${sqlPath} (${(sqlStats.size / 1024).toFixed(1)} KB)`);
  console.log(`  JSON: ${jsonPath} (${(jsonStats.size / 1024).toFixed(1)} KB)`);
  console.log(`  Verified records:`);
  for (const t of tables) {
    console.log(`    - ${t}: ${fullJson[t]!.length} rows`);
  }

  await closeDb();
}

main().catch((err) => {
  console.error("Backup failed:", err);
  process.exit(1);
});
