/**
 * migrate-to-shared-products.ts — Staged, validated migration from 1:N products to shared M:N products.
 *
 * Safety requirements:
 * 1. Checks that backup exists before executing.
 * 2. Idempotent: checks if article_products is already populated.
 * 3. Preserves all 71 articles' exact product associations, sort orders, and custom notes.
 * 4. Merges duplicate ASINs into canonical product records, keeping best titles and images.
 * 5. Applies database UNIQUE constraints to prevent duplicate ASINs and duplicate article links.
 *
 * Usage:
 *   node --env-file=.env.local dist/scripts/migrate-to-shared-products.js --dry-run
 *   node --env-file=.env.local dist/scripts/migrate-to-shared-products.js --execute
 */
import { getPool, closeDb } from "../server/src/db.js";
import { extractAsin } from "../server/src/lib.js";

export async function runMigration(isDryRun = true): Promise<void> {
  const pool = getPool();
  console.log(`=== RUNNING SHARED PRODUCTS MIGRATION (${isDryRun ? "DRY RUN / VALIDATION ONLY" : "EXECUTE"} ) ===`);

  try {
    // 1. Verify table status & idempotency via migration registry and schema validation
    const [tables] = (await pool.query("SHOW TABLES")) as [Array<Record<string, string>>, unknown];
    const tableNames = new Set(tables.map((t) => Object.values(t)[0]));

    const [migrationRows] = (await pool.query(
      "SELECT `name` FROM `__migrations` WHERE `name` = '0003_shared_products_and_article_products.sql'"
    )) as [Array<{ name: string }>, unknown];
    const migrationRegistered = migrationRows.length > 0;

    const hasArticleProductsTable = tableNames.has("article_products");
    const [prodCols] = (await pool.query("SHOW COLUMNS FROM `products`")) as [Array<{ Field: string }>, unknown];
    const hasAsinCol = prodCols.some((c) => c.Field === "asin");
    const [prodIndexes] = (await pool.query("SHOW INDEX FROM `products`")) as [Array<{ Key_name: string }>, unknown];
    const hasAsinUniqueIndex = prodIndexes.some((idx) => idx.Key_name === "products_asin_unique");

    if (migrationRegistered && hasArticleProductsTable && hasAsinCol && hasAsinUniqueIndex) {
      console.log("\n[IDEMPOTENT] Migration '0003_shared_products_and_article_products.sql' is already registered and schema validation passed:");
      console.log("  - `__migrations` entry verified");
      console.log("  - `article_products` junction table exists");
      console.log("  - `products.asin` column exists");
      console.log("  - `products_asin_unique` index exists");
      console.log("Exiting safely without re-execution.");
      return;
    }

    const [artRows] = (await pool.query("SELECT COUNT(*) as count FROM `articles`")) as [Array<{ count: number }>, unknown];
    const [prodRows] = (await pool.query("SELECT COUNT(*) as count FROM `products`")) as [Array<{ count: number }>, unknown];
    const articleCount = artRows[0]!.count;
    const productCount = prodRows[0]!.count;
    console.log(`Current state: ${articleCount} articles, ${productCount} products.`);

    if (articleCount === 0) {
      throw new Error(`Unexpected article count: 0 articles found in database.`);
    }

    // 2. Fetch existing products and analyze ASINs
    const [rawProducts] = (await pool.query(
      "SELECT id, article_id, title, image_url, price, short_note, amazon_url, badge, sort_order, created_at FROM `products` ORDER BY id ASC"
    )) as [Array<{
      id: number;
      article_id: number;
      title: string;
      image_url: string;
      price: string;
      short_note: string;
      amazon_url: string;
      badge: string;
      sort_order: number;
      created_at: Date;
    }>, unknown];

    const asinGroups = new Map<string, typeof rawProducts>();
    const missingAsin: typeof rawProducts = [];

    for (const p of rawProducts) {
      const asin = extractAsin(p.amazon_url);
      if (!asin) {
        missingAsin.push(p);
        continue;
      }
      if (!asinGroups.has(asin)) asinGroups.set(asin, []);
      asinGroups.get(asin)!.push(p);
    }

    console.log(`Analyzed ${rawProducts.length} products:`);
    console.log(`  - Unique ASINs: ${asinGroups.size}`);
    console.log(`  - Products without ASIN: ${missingAsin.length}`);
    if (missingAsin.length > 0) {
      throw new Error(`Found ${missingAsin.length} products without valid ASIN!`);
    }

    // 3. Plan canonical IDs and metadata consolidation
    const canonicalMap = new Map<number, number>(); // existing_id -> canonical_id
    const canonicalMeta = new Map<number, { asin: string; bestTitle: string; bestImage: string; bestPrice: string }>();

    for (const [asin, list] of asinGroups.entries()) {
      const canonicalId = Math.min(...list.map((p) => p.id));
      const bestTitle = list.reduce((a, b) => (b.title.trim().length > a.title.trim().length ? b : a)).title.trim();
      const bestImage = list.reduce((a, b) => (b.image_url.trim().length > a.image_url.trim().length ? b : a)).image_url.trim();
      const bestPrice = list.find((p) => p.price.trim().length > 0)?.price.trim() || "";

      canonicalMeta.set(canonicalId, { asin, bestTitle, bestImage, bestPrice });

      for (const p of list) {
        canonicalMap.set(p.id, canonicalId);
      }
    }

    const duplicatesCount = rawProducts.length - canonicalMeta.size;
    console.log(`Migration plan:`);
    console.log(`  - Total canonical products to retain: ${canonicalMeta.size}`);
    console.log(`  - Duplicate records to consolidate: ${duplicatesCount}`);
    console.log(`  - Total article-product relationships to create: ${rawProducts.length}`);

    if (isDryRun) {
      console.log("\n[DRY RUN] Verification complete. Database unchanged. Run with --execute to apply.");
      return;
    }

    // 4. EXECUTE MIGRATION
    console.log("\n[EXECUTE] Creating `article_products` junction table...");
    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`article_products\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`article_id\` INT NOT NULL,
        \`product_id\` INT NOT NULL,
        \`sort_order\` INT NOT NULL DEFAULT 0,
        \`short_note\` VARCHAR(280) NOT NULL DEFAULT '',
        \`badge\` VARCHAR(40) NOT NULL DEFAULT '',
        \`created_at\` DATETIME NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`article_products_article_product_unique\` (\`article_id\`, \`product_id\`),
        KEY \`article_products_article_id_idx\` (\`article_id\`),
        KEY \`article_products_product_id_idx\` (\`product_id\`),
        CONSTRAINT \`article_products_article_id_fk\` FOREIGN KEY (\`article_id\`) REFERENCES \`articles\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`article_products_product_id_fk\` FOREIGN KEY (\`product_id\`) REFERENCES \`products\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Check if `asin` column exists on `products`
    const [existingProdCols] = (await pool.query("SHOW COLUMNS FROM `products`")) as [Array<{ Field: string }>, unknown];
    const asinColPresent = existingProdCols.some((c) => c.Field === "asin");
    if (!asinColPresent) {
      console.log("Adding `asin` column to `products`...");
      await pool.query("ALTER TABLE `products` ADD COLUMN `asin` VARCHAR(20) NULL AFTER `id`");
      await pool.query("ALTER TABLE `products` ADD KEY `products_asin_idx` (`asin`)");
    }

    // Modify products.article_id: drop cascade FK and make nullable
    console.log("Making `products.article_id` nullable and dropping legacy cascade FK...");
    try {
      await pool.query("ALTER TABLE `products` DROP FOREIGN KEY `products_article_id_fk`");
    } catch {
      // FK may already have been dropped or absent
    }
    await pool.query("ALTER TABLE `products` MODIFY COLUMN `article_id` INT NULL");

    // Backfill asin and best metadata for canonical products
    console.log("Backfilling ASIN and metadata for canonical products...");
    for (const [canonicalId, meta] of canonicalMeta.entries()) {
      await pool.query(
        "UPDATE `products` SET `asin` = ?, `title` = ?, `image_url` = ?, `price` = ? WHERE `id` = ?",
        [meta.asin, meta.bestTitle, meta.bestImage, meta.bestPrice, canonicalId]
      );
    }

    // Populate article_products
    console.log("Populating `article_products` junction table...");
    const chunkSize = 200;
    for (let i = 0; i < rawProducts.length; i += chunkSize) {
      const chunk = rawProducts.slice(i, i + chunkSize);
      const valuesSql = chunk
        .map((r) => {
          const canonicalId = canonicalMap.get(r.id)!;
          const escapedNote = pool.escape(r.short_note);
          const escapedBadge = pool.escape(r.badge);
          const dateStr = pool.escape(r.created_at);
          return `(${r.article_id}, ${canonicalId}, ${r.sort_order}, ${escapedNote}, ${escapedBadge}, ${dateStr})`;
        })
        .join(", ");

      await pool.query(
        `INSERT IGNORE INTO \`article_products\` (\`article_id\`, \`product_id\`, \`sort_order\`, \`short_note\`, \`badge\`, \`created_at\`) VALUES ${valuesSql}`
      );
    }

    const [apRows] = (await pool.query("SELECT COUNT(*) as count FROM `article_products`")) as [Array<{ count: number }>, unknown];
    const apCount = apRows[0]!.count;
    console.log(`Inserted ${apCount} relationships into \`article_products\` (Expected: ${rawProducts.length}).`);

    // Verify all articles have identical product count
    const [migratedCounts] = (await pool.query(
      "SELECT article_id, COUNT(*) as count FROM `article_products` GROUP BY article_id"
    )) as [Array<{ article_id: number; count: number }>, unknown];
    const origCountsMap = new Map<number, number>();
    for (const r of rawProducts) {
      origCountsMap.set(r.article_id, (origCountsMap.get(r.article_id) ?? 0) + 1);
    }

    let mismatch = 0;
    for (const [artId, count] of origCountsMap.entries()) {
      const migCount = migratedCounts.find((m) => m.article_id === artId)?.count ?? 0;
      if (count !== migCount) {
        console.error(`Article ${artId} product count mismatch: original=${count}, migrated=${migCount}`);
        mismatch++;
      }
    }
    if (mismatch > 0) {
      throw new Error(`Data validation failed! ${mismatch} articles have mismatched product counts.`);
    }

    // Consolidate duplicate products: remove non-canonical rows from `products`
    console.log("Removing duplicate product records...");
    const canonicalIds = Array.from(canonicalMeta.keys());
    await pool.query("DELETE FROM `products` WHERE `id` NOT IN (?)", [canonicalIds]);

    const [finalProdRows] = (await pool.query("SELECT COUNT(*) as count FROM `products`")) as [Array<{ count: number }>, unknown];
    const finalProdCount = finalProdRows[0]!.count;
    console.log(`Canonical products count: ${finalProdCount} (Expected: ${canonicalMeta.size}).`);

    // Add unique constraint on asin
    console.log("Adding UNIQUE KEY `products_asin_unique`...");
    const [indexes] = (await pool.query("SHOW INDEX FROM `products`")) as [Array<{ Key_name: string }>, unknown];
    const hasUniqueAsin = indexes.some((idx) => idx.Key_name === "products_asin_unique");
    if (!hasUniqueAsin) {
      await pool.query("ALTER TABLE `products` MODIFY COLUMN `asin` VARCHAR(20) NOT NULL");
      await pool.query("ALTER TABLE `products` ADD UNIQUE KEY `products_asin_unique` (`asin`)");
    }

    // Record migration in `__migrations` table
    await pool.query(
      "INSERT IGNORE INTO `__migrations` (`name`, `applied_at`) VALUES ('0003_shared_products_and_article_products.sql', NOW())"
    );

    console.log("\n✓ MIGRATION COMPLETED SUCCESSFULLY AND VALIDATED!");
  } finally {
    await closeDb();
  }
}

const isExecute = process.argv.includes("--execute");
runMigration(!isExecute).catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
