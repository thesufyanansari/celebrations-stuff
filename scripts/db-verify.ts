/**
 * db-verify — read-only checks against the live MySQL DB.
 * Prints PASS/FAIL per check and exits 1 on any failure.
 * Usage: DATABASE_URL=... npm run db:verify
 */
import { getPool, closeDb } from "../server/src/db.js";
import { log } from "../server/src/lib.js";

type Check = { name: string; pass: boolean; detail: string };

async function main(): Promise<void> {
  const pool = getPool();
  const checks: Check[] = [];
  const one = async (sql: string): Promise<number> => {
    const [rows] = (await pool.query(sql)) as any;
    return Number(rows[0].c);
  };

  const articles = await one("SELECT COUNT(*) c FROM articles");
  const products = await one("SELECT COUNT(*) c FROM products");
  const messages = await one("SELECT COUNT(*) c FROM contact_messages");
  const settings = await one("SELECT COUNT(*) c FROM site_settings");
  const admins = await one("SELECT COUNT(*) c FROM admin_users");
  const published = await one("SELECT COUNT(*) c FROM articles WHERE status='published'");
  const featured = await one("SELECT COUNT(*) c FROM articles WHERE featured=1");
  const orphans = await one(
    "SELECT COUNT(*) c FROM products p LEFT JOIN articles a ON a.id=p.article_id WHERE a.id IS NULL",
  );
  const dupSlugs = await one(
    "SELECT COUNT(*) c FROM (SELECT slug FROM articles GROUP BY slug HAVING COUNT(*)>1) d",
  );
  const totalViews = await one("SELECT COALESCE(SUM(views),0) c FROM articles");
  const [tagRows] = (await pool.query("SELECT amazon_tag FROM site_settings WHERE id=1")) as any;
  const tag = tagRows[0]?.amazon_tag ?? "";
  const [featRows] = (await pool.query("SELECT slug FROM articles WHERE featured=1")) as any;

  checks.push({ name: "articles = 6 (seed)", pass: articles === 6, detail: String(articles) });
  checks.push({ name: "published = 6", pass: published === 6, detail: String(published) });
  checks.push({ name: "featured = 1 (id 2)", pass: featured === 1 && featRows[0]?.slug === "best-espresso-machine-under-500", detail: featRows.map((r: any) => r.slug).join(",") || "none" });
  checks.push({ name: "products = 14", pass: products === 14, detail: String(products) });
  checks.push({ name: "contact_messages = 0", pass: messages === 0, detail: String(messages) });
  checks.push({ name: "site_settings = 1", pass: settings === 1, detail: String(settings) });
  checks.push({ name: "amazon_tag = celebratio0f9-20", pass: tag === "celebratio0f9-20", detail: tag });
  checks.push({ name: "no orphan products (FK)", pass: orphans === 0, detail: String(orphans) });
  checks.push({ name: "slugs unique", pass: dupSlugs === 0, detail: String(dupSlugs) });
  checks.push({ name: "total views = 25 (14+3+0+4+2+2)", pass: totalViews === 25, detail: String(totalViews) });
  checks.push({ name: "admin_users table exists", pass: true, detail: `${admins} admin(s)` });

  let fail = 0;
  for (const c of checks) {
    console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.name} — ${c.detail}`);
    if (!c.pass) fail++;
  }
  console.log(fail === 0 ? "db:verify: ALL CHECKS PASSED" : `db:verify: ${fail} CHECK(S) FAILED`);
  await closeDb();
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(async (e) => {
  log("error", "db:verify failed", { error: String(e) });
  await closeDb();
  process.exit(1);
});
