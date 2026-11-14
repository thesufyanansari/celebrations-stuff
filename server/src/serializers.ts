import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { articles, articleProducts, contactMessages, products, siteSettings } from "./schema.js";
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

export function toProduct(row: {
  id: number;
  articleId?: number | null;
  title: string;
  imageUrl: string;
  price: string;
  shortNote?: string;
  amazonUrl: string;
  badge?: string;
  sortOrder?: number;
  asin?: string | null;
}) {
  return {
    id: row.id,
    articleId: row.articleId ?? 0,
    title: row.title,
    imageUrl: row.imageUrl,
    price: row.price,
    shortNote: row.shortNote ?? "",
    amazonUrl: row.amazonUrl,
    badge: row.badge ?? "",
    sortOrder: row.sortOrder ?? 0,
    asin: row.asin ?? undefined,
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

/** Retrieve all products attached to a specific article, with dual-table backward compatibility. */
export async function getProductsForArticle(
  db: import("./db.js").Db,
  articleId: number,
): Promise<Array<ReturnType<typeof toProduct>>> {
  try {
    const apRows = await db
      .select({
        id: products.id,
        articleId: articleProducts.articleId,
        title: products.title,
        imageUrl: products.imageUrl,
        price: products.price,
        shortNote: articleProducts.shortNote,
        amazonUrl: products.amazonUrl,
        badge: articleProducts.badge,
        sortOrder: articleProducts.sortOrder,
        asin: products.asin,
      })
      .from(articleProducts)
      .innerJoin(products, eq(articleProducts.productId, products.id))
      .where(eq(articleProducts.articleId, articleId))
      .orderBy(asc(articleProducts.sortOrder), asc(articleProducts.id));

    if (apRows.length > 0) {
      return apRows.map(toProduct);
    }
  } catch {
    // If article_products table doesn't exist yet or query fails, fall back to legacy table
  }

  const legacyRows = await db
    .select({
      id: products.id,
      articleId: products.articleId,
      title: products.title,
      imageUrl: products.imageUrl,
      price: products.price,
      shortNote: products.shortNote,
      amazonUrl: products.amazonUrl,
      badge: products.badge,
      sortOrder: products.sortOrder,
    })
    .from(products)
    .where(eq(products.articleId, articleId))
    .orderBy(asc(products.sortOrder), asc(products.id));

  return legacyRows.map((r) => toProduct({ ...r, asin: extractAsin(r.amazonUrl) }));
}

/** One pass over all products -> articleId => count (dual-table compatible). */
export async function productCounts(db: import("./db.js").Db): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  try {
    const apCounts = await db
      .select({
        articleId: articleProducts.articleId,
        count: sql<number>`count(*)`.as("count"),
      })
      .from(articleProducts)
      .groupBy(articleProducts.articleId);

    if (apCounts.length > 0) {
      for (const row of apCounts) {
        map.set(row.articleId, Number(row.count));
      }
      return map;
    }
  } catch {
    // fall through to legacy table
  }

  const prods = await db.select({ articleId: products.articleId }).from(products);
  for (const p of prods) {
    if (p.articleId !== null && p.articleId !== undefined) {
      map.set(p.articleId, (map.get(p.articleId) ?? 0) + 1);
    }
  }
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
  const candidateProducts: Array<{
    product: {
      id: number;
      title: string;
      imageUrl: string;
      price: string;
      amazonUrl: string;
      asin?: string | null;
      shortNote?: string;
      badge?: string;
      sortOrder?: number;
    };
    article: ArticleRow;
    shortNote: string;
    badge: string;
    sortOrder: number;
  }> = [];

  try {
    const pubArticleIds = pubArticles.map((a) => a.id);
    const apRows = await db
      .select({
        product: products,
        articleProduct: articleProducts,
      })
      .from(articleProducts)
      .innerJoin(products, eq(articleProducts.productId, products.id))
      .where(inArray(articleProducts.articleId, pubArticleIds))
      .orderBy(asc(articleProducts.sortOrder), asc(articleProducts.id));

    if (apRows.length > 0) {
      const prodsByArticle = new Map<number, typeof apRows>();
      for (const r of apRows) {
        let list = prodsByArticle.get(r.articleProduct.articleId);
        if (!list) {
          list = [];
          prodsByArticle.set(r.articleProduct.articleId, list);
        }
        list.push(r);
      }
      for (const art of pubArticles) {
        const artProds = prodsByArticle.get(art.id) || [];
        for (const item of artProds) {
          candidateProducts.push({
            product: item.product,
            article: art,
            shortNote: item.articleProduct.shortNote,
            badge: item.articleProduct.badge,
            sortOrder: item.articleProduct.sortOrder,
          });
        }
      }
    }
  } catch {
    // fall through to legacy
  }

  if (candidateProducts.length === 0) {
    const allProds = await db
      .select({
        id: products.id,
        articleId: products.articleId,
        title: products.title,
        imageUrl: products.imageUrl,
        price: products.price,
        shortNote: products.shortNote,
        amazonUrl: products.amazonUrl,
        badge: products.badge,
        sortOrder: products.sortOrder,
      })
      .from(products)
      .orderBy(asc(products.sortOrder), asc(products.id));
    const prodsByArticle = new Map<number, typeof allProds>();
    for (const p of allProds) {
      if (p.articleId === null || !articleMap.has(p.articleId)) continue;
      let list = prodsByArticle.get(p.articleId);
      if (!list) {
        list = [];
        prodsByArticle.set(p.articleId, list);
      }
      list.push(p);
    }
    for (const art of pubArticles) {
      const artProds = prodsByArticle.get(art.id) || [];
      for (const p of artProds) {
        candidateProducts.push({
          product: p,
          article: art,
          shortNote: p.shortNote,
          badge: p.badge,
          sortOrder: p.sortOrder,
        });
      }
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
    const asin = item.product.asin || extractAsin(item.product.amazonUrl);
    const key = asin || item.product.title.toLowerCase().trim();
    if (asin && seenAsins.has(asin)) continue;
    if (seenKeys.has(key)) continue;

    if (asin) seenAsins.add(asin);
    seenKeys.add(key);

    deduplicated.push({
      ...toProduct({
        ...item.product,
        articleId: item.article.id,
        shortNote: item.shortNote,
        badge: item.badge,
        sortOrder: item.sortOrder,
      }),
      amazonUrl: withTag(item.product.amazonUrl, amazonTag),
      articleTitle: item.article.title,
      articleSlug: item.article.slug,
      articleCategory: item.article.category,
    });

    if (deduplicated.length >= 72) break;
  }

  if (deduplicated.length === 0) return [];

  // Deterministic 24-hour rotation with immediate new article priority:
  const latestArticle = pubArticles[0]!;
  const msPerDay = 86_400_000;
  const articleEpochDay = Math.floor(new Date(latestArticle.createdAt).getTime() / msPerDay);
  const refEpochDay = Math.floor(referenceDate.getTime() / msPerDay);
  const elapsedDays = Math.max(0, refEpochDay - articleEpochDay);
  const offset = (elapsedDays * 3) % deduplicated.length;

  const rotated = [...deduplicated.slice(offset), ...deduplicated.slice(0, offset)];
  return rotated.slice(0, limit);
}
