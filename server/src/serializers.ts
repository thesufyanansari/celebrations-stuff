import { asc, desc, eq } from "drizzle-orm";
import { articles, contactMessages, products, siteSettings } from "./schema.js";
import { extractAsin, withTag } from "./lib.js";

type ArticleRow = typeof articles.$inferSelect;
type ProductRow = typeof products.$inferSelect;
type SettingsRow = typeof siteSettings.$inferSelect;
type MessageRow = typeof contactMessages.$inferSelect;

function iso(d: Date | string): string {
  return d instanceof Date ? d.toISOString() : new Date(d).toISOString();
}

/** camelCase article shape — identical fields to the original articleShape. */
export function toArticle(row: ArticleRow, productCount: number) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    content: row.content,
    coverImageUrl: row.coverImageUrl,
    category: row.category,
    tags: row.tags,
    status: row.status,
    featured: row.featured,
    views: row.views,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    productCount,
  };
}

export function toProduct(row: ProductRow) {
  return {
    id: row.id,
    articleId: row.articleId,
    title: row.title,
    imageUrl: row.imageUrl,
    price: row.price,
    shortNote: row.shortNote,
    amazonUrl: row.amazonUrl,
    badge: row.badge,
    sortOrder: row.sortOrder,
  };
}

export function toSettings(row: SettingsRow) {
  return {
    siteName: row.siteName,
    tagline: row.tagline,
    amazonTag: row.amazonTag,
    adsEnabled: row.adsEnabled,
    headerAdCode: row.headerAdCode,
    sidebarAdCode: row.sidebarAdCode,
    inArticleAdCode: row.inArticleAdCode,
    footerAdCode: row.footerAdCode,
    disclosure: row.disclosure,
  };
}

export function toMessage(row: MessageRow) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    message: row.message,
    createdAt: iso(row.createdAt),
  };
}

/** One pass over all products -> articleId => count (as in actions.ts). */
export async function productCounts(db: import("./db.js").Db): Promise<Map<number, number>> {
  const prods = await db.select({ articleId: products.articleId }).from(products);
  const map = new Map<number, number>();
  for (const p of prods) map.set(p.articleId, (map.get(p.articleId) ?? 0) + 1);
  return map;
}

export async function getTrendingProducts(
  db: import("./db.js").Db,
  amazonTag: string,
  limit = 48,
  referenceDate: Date = new Date(),
) {
  const pubArticles = await db
    .select()
    .from(articles)
    .where(eq(articles.status, "published"))
    .orderBy(desc(articles.createdAt), desc(articles.id));

  if (pubArticles.length === 0) return [];

  const articleMap = new Map(pubArticles.map((a) => [a.id, a]));
  const allProds = await db.select().from(products).orderBy(asc(products.sortOrder), asc(products.id));

  // Group products by article
  const prodsByArticle = new Map<number, ProductRow[]>();
  for (const p of allProds) {
    if (!articleMap.has(p.articleId)) continue;
    let list = prodsByArticle.get(p.articleId);
    if (!list) {
      list = [];
      prodsByArticle.set(p.articleId, list);
    }
    list.push(p);
  }

  // Interleave candidate products in order of newest article first, taking their top products in sortOrder
  const candidateProducts: Array<{ product: ProductRow; article: ArticleRow }> = [];
  for (const art of pubArticles) {
    const artProds = prodsByArticle.get(art.id) || [];
    for (const p of artProds) {
      candidateProducts.push({ product: p, article: art });
    }
  }

  // Deduplicate products across articles by ASIN (or title/URL)
  const seenAsins = new Set<string>();
  const seenKeys = new Set<string>();
  const deduplicated: Array<
    ReturnType<typeof toProduct> & {
      articleTitle: string;
      articleSlug: string;
      articleCategory: string;
    }
  > = [];

  for (const item of candidateProducts) {
    const asin = extractAsin(item.product.amazonUrl);
    const key = asin || item.product.title.toLowerCase().trim();
    if (asin && seenAsins.has(asin)) continue;
    if (seenKeys.has(key)) continue;

    if (asin) seenAsins.add(asin);
    seenKeys.add(key);

    deduplicated.push({
      ...toProduct(item.product),
      amazonUrl: withTag(item.product.amazonUrl, amazonTag),
      articleTitle: item.article.title,
      articleSlug: item.article.slug,
      articleCategory: item.article.category,
    });

    if (deduplicated.length >= 72) break;
  }

  if (deduplicated.length === 0) return [];

  // Deterministic 24-hour rotation with immediate new article priority:
  // 1. Calculate elapsed calendar days (UTC) between latest published article and reference date.
  // 2. When a new article is published on a given day, elapsedDays is 0, so its top products appear immediately on slide 1.
  // 3. Throughout each 24-hour day (UTC), refEpochDay is constant, so refreshing the page never reshuffles products.
  // 4. Each subsequent 24-hour day shifts the starting product group by exactly 3 cards.
  // 5. Circular rotation guarantees all products remain accessible through carousel navigation.
  const latestArticle = pubArticles[0]!;
  const msPerDay = 86_400_000;
  const articleEpochDay = Math.floor(new Date(latestArticle.createdAt).getTime() / msPerDay);
  const refEpochDay = Math.floor(referenceDate.getTime() / msPerDay);
  const elapsedDays = Math.max(0, refEpochDay - articleEpochDay);
  const offset = (elapsedDays * 3) % deduplicated.length;

  const rotated = [...deduplicated.slice(offset), ...deduplicated.slice(0, offset)];
  return rotated.slice(0, limit);
}
