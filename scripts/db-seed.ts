/**
 * db-seed — idempotent import of work/shared/seed.json into MySQL.
 * INSERT ... ON DUPLICATE KEY UPDATE, preserving PKs / slugs / timestamps /
 * views / featured exactly as in the seed. Safe to re-run.
 * Usage: DATABASE_URL=... npm run db:seed [-- --seed ../shared/seed.json]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getPool, closeDb } from "../server/src/db.js";
import { log } from "../server/src/lib.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Seed lives at work/shared/seed.json. From source (scripts/) that is
// ../../shared; from the build (dist/scripts/) it is ../../../shared.
const DEFAULT_SEED = [
  path.resolve(__dirname, "../../data/seed.json"),
  path.resolve(__dirname, "../../shared/seed.json"),
  path.resolve(__dirname, "../../../shared/seed.json"),
  path.resolve(__dirname, "../../../data/seed.json"),
].find((p) => fs.existsSync(p)) ?? path.resolve(__dirname, "../../data/seed.json");

const toDate = (ms: number) => new Date(ms);

async function main(): Promise<void> {
  const argIdx = process.argv.indexOf("--seed");
  const seedPath = argIdx >= 0 ? path.resolve(process.argv[argIdx + 1]!) : DEFAULT_SEED;
  const seed = JSON.parse(fs.readFileSync(seedPath, "utf8")) as {
    articles: any[];
    products: any[];
    contact_messages: any[];
    site_settings: any[];
  };
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const a of seed.articles) {
      await conn.query(
        `INSERT INTO articles (id, title, slug, excerpt, content, cover_image_url, category, tags, status, featured, views, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE title=VALUES(title), slug=VALUES(slug), excerpt=VALUES(excerpt), content=VALUES(content),
           cover_image_url=VALUES(cover_image_url), category=VALUES(category), tags=VALUES(tags), status=VALUES(status),
           featured=VALUES(featured), views=VALUES(views), created_at=VALUES(created_at), updated_at=VALUES(updated_at)`,
        [a.id, a.title, a.slug, a.excerpt, a.content, a.cover_image_url, a.category, a.tags, a.status, a.featured, a.views, toDate(a.created_at), toDate(a.updated_at)],
      );
    }
    for (const p of seed.products) {
      await conn.query(
        `INSERT INTO products (id, article_id, title, image_url, price, short_note, amazon_url, badge, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE article_id=VALUES(article_id), title=VALUES(title), image_url=VALUES(image_url),
           price=VALUES(price), short_note=VALUES(short_note), amazon_url=VALUES(amazon_url), badge=VALUES(badge),
           sort_order=VALUES(sort_order), created_at=VALUES(created_at)`,
        [p.id, p.article_id, p.title, p.image_url, p.price, p.short_note, p.amazon_url, p.badge, p.sort_order, toDate(p.created_at)],
      );
    }
    for (const s of seed.site_settings ?? []) {
      await conn.query(
        `INSERT INTO site_settings (id, site_name, tagline, amazon_tag, ads_enabled, header_ad_code, sidebar_ad_code, in_article_ad_code, footer_ad_code, disclosure)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE site_name=VALUES(site_name), tagline=VALUES(tagline), amazon_tag=VALUES(amazon_tag),
           ads_enabled=VALUES(ads_enabled), header_ad_code=VALUES(header_ad_code), sidebar_ad_code=VALUES(sidebar_ad_code),
           in_article_ad_code=VALUES(in_article_ad_code), footer_ad_code=VALUES(footer_ad_code), disclosure=VALUES(disclosure)`,
        [s.id, s.site_name, s.tagline, s.amazon_tag, s.ads_enabled, s.header_ad_code, s.sidebar_ad_code, s.in_article_ad_code, s.footer_ad_code, s.disclosure],
      );
    }
    for (const m of seed.contact_messages ?? []) {
      await conn.query(
        `INSERT INTO contact_messages (id, name, email, message, created_at) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name=VALUES(name), email=VALUES(email), message=VALUES(message), created_at=VALUES(created_at)`,
        [m.id, m.name, m.email, m.message, toDate(m.created_at)],
      );
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }

  // Verification table (same checks as db-verify, printed here too).
  const [[a]] = await pool.query("SELECT COUNT(*) c FROM articles") as any;
  const [[p]] = await pool.query("SELECT COUNT(*) c FROM products") as any;
  const [[m]] = await pool.query("SELECT COUNT(*) c FROM contact_messages") as any;
  const [[s]] = await pool.query("SELECT COUNT(*) c FROM site_settings") as any;
  const [[f]] = await pool.query("SELECT COUNT(*) c FROM articles WHERE featured=1") as any;
  const [[pub]] = await pool.query("SELECT COUNT(*) c FROM articles WHERE status='published'") as any;
  const rows = await pool.query("SELECT slug, views, featured FROM articles ORDER BY id") as any;
  console.log("seed verification:");
  console.table({
    articles: a.c,
    published: pub.c,
    featured: f.c,
    products: p.c,
    contact_messages: m.c,
    site_settings: s.c,
  });
  for (const r of rows[0]) console.log(`  #${r.slug} views=${r.views} featured=${r.featured}`);
  log("info", "db:seed done", { articles: a.c, products: p.c });
  await closeDb();
}

main().catch(async (e) => {
  log("error", "db:seed failed", { error: String(e) });
  await closeDb();
  process.exit(1);
});
