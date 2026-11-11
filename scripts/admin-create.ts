/**
 * admin-create — create (or update the password of) an admin account.
 * Idempotent: if ADMIN_EMAIL already exists, its password is replaced.
 * Password comes ONLY from env ADMIN_PASSWORD or an interactive stdin
 * prompt — never hardcoded, never logged. Minimum 12 characters.
 * Usage:
 *   ADMIN_EMAIL=a@b.com ADMIN_PASSWORD='...' npm run admin:create
 *   ADMIN_EMAIL=a@b.com npm run admin:create   # prompts on stdin
 */
import readline from "node:readline";
import { getPool, closeDb } from "../server/src/db.js";
import { hashPassword } from "../server/src/routes.js";
import { log } from "../server/src/lib.js";

function promptPassword(): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question("Admin password (min 12 chars): ", (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main(): Promise<void> {
  const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error("ADMIN_EMAIL env var is required and must be a valid email.");
    process.exit(2);
  }
  let password = process.env.ADMIN_PASSWORD ?? "";
  if (!password) password = await promptPassword();
  if (password.length < 12) {
    console.error("Password must be at least 12 characters.");
    process.exit(2);
  }
  const hash = await hashPassword(password);
  const pool = getPool();
  const [existing] = (await pool.query("SELECT id FROM admin_users WHERE email=?", [email])) as any;
  if (existing.length) {
    await pool.query("UPDATE admin_users SET password_hash=? WHERE email=?", [hash, email]);
    log("info", "admin password updated", { email });
  } else {
    await pool.query("INSERT INTO admin_users (email, password_hash, created_at) VALUES (?, ?, NOW())", [email, hash]);
    log("info", "admin created", { email });
  }
  console.log(`Admin ready: ${email}`);
  await closeDb();
}

main().catch(async (e) => {
  log("error", "admin:create failed", { error: String(e) });
  await closeDb();
  process.exit(1);
});
