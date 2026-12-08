import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { articles, articleProducts, contactMessages, products, siteSettings } from "./schema.js";
import { extractAsin, withTag } from "./lib.js";

type ArticleRow = typeof articles.$inferSelect;
type SettingsRow = typeof siteSettings.$inferSelect;
type MessageRow = typeof contactMessages.$inferSelect;

function iso(d: Date | string): string {
  return d instanceof Date ? d.toISOString() : new Date(d).toISOString();
}

export function computeReadTimeMinutes(content: string): number {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

export interface ArticleSummaryRow {
  id: number;
  title: string;
  slug: string;
  excerpt: string;
  coverImageUrl: string;
  category: string;
  status: string;
  featured: boolean;
  views: number;
  createdAt: Date | string;
  updatedAt: Date | string;
  readTimeMinutes?: number | string | null;
  productCount?: number | string | null;
}

/** Lightweight summary column projection (excludes longtext `content` and `tags`). */
export const articleSummaryColumns = {
  id: articles.id,
  title: articles.title,
  slug: articles.slug,
  excerpt: articles.excerpt,
  coverImageUrl: articles.coverImageUrl,
  category: articles.category,
  status: articles.status,
  featured: articles.featured,
  views: articles.views,
  createdAt: articles.createdAt,
  updatedAt: articles.updatedAt,
  readTimeMinutes: sql<number>`GREATEST(1, ROUND(CHAR_LENGTH(${articles.content}) / 1150))`,
  productCount: sql<number>`(SELECT COUNT(*) FROM article_products ap WHERE ap.article_id = ${articles.id})`,
};

/** Lightweight article summary DTO — never includes full article `content`. */
export function toArticleSummary(row: ArticleSummaryRow, productCount = 0) {
  const rt = Number(row.readTimeMinutes);
  const resolvedProductCount =
    row.productCount !== undefined && row.productCount !== null ? Number(row.productCount) : productCount;
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    coverImageUrl: row.coverImageUrl,
    category: row.category,
    status: row.status,
    featured: row.featured,
    views: row.views,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    productCount: Number.isFinite(resolvedProductCount) ? resolvedProductCount : productCount,
    readTimeMinutes: Number.isFinite(rt) && rt > 0 ? Math.round(rt) : 1,
  };
}

/** Full camelCase article shape (used on single-article view & admin editor). */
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
    readTimeMinutes: computeReadTimeMinutes(row.content),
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

/** Product counts scoped to an explicit list of articleIds (or all if omitted). */
export async function productCounts(
  db: import("./db.js").Db,
  articleIds?: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (articleIds && articleIds.length === 0) return map;

  try {
    const query = db
      .select({
        articleId: articleProducts.articleId,
        count: sql<number>`count(*)`.as("count"),
      })
      .from(articleProducts);

    const apCounts = articleIds
      ? await query.where(inArray(articleProducts.articleId, articleIds)).groupBy(articleProducts.articleId)
      : await query.groupBy(articleProducts.articleId);

    if (apCounts.length > 0 || articleIds) {
      for (const row of apCounts) {
        map.set(row.articleId, Number(row.count));
      }
      if (apCounts.length > 0) return map;
    }
  } catch {
    // fall through to legacy table
  }

  const legacyQuery = db.select({ articleId: products.articleId }).from(products);
  const prods = articleIds
    ? await legacyQuery.where(inArray(products.articleId, articleIds))
    : await legacyQuery;
  for (const p of prods) {
    if (p.articleId !== null && p.articleId !== undefined) {
      map.set(p.articleId, (map.get(p.articleId) ?? 0) + 1);
    }
  }
  return map;
}

/** Fast aggregate of published article counts per category via SQL GROUP BY. */
export async function getPublishedCategoryStats(db: import("./db.js").Db) {
  const rows = await db
    .select({
      category: articles.category,
      count: sql<number>`count(*)`.as("count"),
    })
    .from(articles)
    .where(eq(articles.status, "published"))
    .groupBy(articles.category);

  const countsByCategory = new Map<string, number>();
  const activeSet = new Set<string>();
  let totalCount = 0;
  for (const r of rows) {
    const cat = r.category.trim();
    const n = Number(r.count) || 0;
    totalCount += n;
    if (cat) {
      activeSet.add(cat);
      countsByCategory.set(cat.toLowerCase(), (countsByCategory.get(cat.toLowerCase()) ?? 0) + n);
    }
  }
  const activeCategories = [...activeSet].sort();
  return { activeCategories, totalCount, countsByCategory };
}

type TrendingArticleMeta = {
  id: number;
  title: string;
  slug: string;
  category: string;
  createdAt: Date;
};

async function collectTrendingBatch(
  db: import("./db.js").Db,
  articleSlice: TrendingArticleMeta[],
  amazonTag: string,
  seenAsins: Set<string>,
  seenKeys: Set<string>,
  out: Array<
    ReturnType<typeof toProduct> & {
      articleTitle: string;
      articleSlug: string;
      articleCategory: string;
    }
  >,
  maxTotal = 72,
) {
  if (articleSlice.length === 0 || out.length >= maxTotal) return;
  const ids = articleSlice.map((a) => a.id);
  const articleMap = new Map(articleSlice.map((a) => [a.id, a]));
  const candidates: Array<{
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
    article: TrendingArticleMeta;
    shortNote: string;
    badge: string;
    sortOrder: number;
  }> = [];

  try {
    const apRows = await db
      .select({
        product: products,
        articleProduct: articleProducts,
      })
      .from(articleProducts)
      .innerJoin(products, eq(articleProducts.productId, products.id))
      .where(inArray(articleProducts.articleId, ids))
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
      for (const art of articleSlice) {
        for (const item of prodsByArticle.get(art.id) || []) {
          candidates.push({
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

  if (candidates.length === 0) {
    const legacyProds = await db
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
      .where(inArray(products.articleId, ids))
      .orderBy(asc(products.sortOrder), asc(products.id));

    const prodsByArticle = new Map<number, typeof legacyProds>();
    for (const p of legacyProds) {
      if (p.articleId === null || !articleMap.has(p.articleId)) continue;
      let list = prodsByArticle.get(p.articleId);
      if (!list) {
        list = [];
        prodsByArticle.set(p.articleId, list);
      }
      list.push(p);
    }
    for (const art of articleSlice) {
      for (const p of prodsByArticle.get(art.id) || []) {
        candidates.push({
          product: p,
          article: art,
          shortNote: p.shortNote,
          badge: p.badge,
          sortOrder: p.sortOrder,
        });
      }
    }
  }

  for (const item of candidates) {
    const asin = item.product.asin || extractAsin(item.product.amazonUrl);
    const key = asin || item.product.title.toLowerCase().trim();
    if (asin && seenAsins.has(asin)) continue;
    if (seenKeys.has(key)) continue;

    if (asin) seenAsins.add(asin);
    seenKeys.add(key);

    out.push({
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

    if (out.length >= maxTotal) break;
  }
}

export async function getTrendingProductsPool(
  db: import("./db.js").Db,
  amazonTag: string,
  maxPool = 48,
  referenceDate: Date = new Date(),
  latestPublishedAt?: Date | string,
) {
  const seenAsins = new Set<string>();
  const seenKeys = new Set<string>();
  const deduplicated: Array<
    ReturnType<typeof toProduct> & {
      articleTitle: string;
      articleSlug: string;
      articleCategory: string;
    }
  > = [];

  const targetPool = 72;
  let newestArticleCreatedAt: Date | string | undefined = latestPublishedAt;

  // Fast single-JOIN query scoped to the newest 20 published articles (avoids filesorting all products).
  try {
    const topArticles = db
      .select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        category: articles.category,
        createdAt: articles.createdAt,
      })
      .from(articles)
      .where(eq(articles.status, "published"))
      .orderBy(desc(articles.createdAt), desc(articles.id))
      .limit(20)
      .as("top_articles");

    const joinedRows = await db
      .select({
        product: {
          id: products.id,
          title: products.title,
          imageUrl: products.imageUrl,
          price: products.price,
          shortNote: products.shortNote,
          amazonUrl: products.amazonUrl,
          badge: products.badge,
          sortOrder: products.sortOrder,
          asin: products.asin,
        },
        articleProduct: {
          articleId: articleProducts.articleId,
          shortNote: articleProducts.shortNote,
          badge: articleProducts.badge,
          sortOrder: articleProducts.sortOrder,
        },
        articleTitle: topArticles.title,
        articleSlug: topArticles.slug,
        articleCategory: topArticles.category,
        articleCreatedAt: topArticles.createdAt,
      })
      .from(topArticles)
      .innerJoin(articleProducts, eq(articleProducts.articleId, topArticles.id))
      .innerJoin(products, eq(articleProducts.productId, products.id))
      .orderBy(desc(topArticles.createdAt), desc(topArticles.id), asc(articleProducts.sortOrder), asc(articleProducts.id))
      .limit(150);

    if (joinedRows.length > 0) {
      if (!newestArticleCreatedAt) newestArticleCreatedAt = joinedRows[0]!.articleCreatedAt;
      for (const row of joinedRows) {
        const asin = row.product.asin || extractAsin(row.product.amazonUrl);
        const key = asin || row.product.title.toLowerCase().trim();
        if (asin && seenAsins.has(asin)) continue;
        if (seenKeys.has(key)) continue;

        if (asin) seenAsins.add(asin);
        seenKeys.add(key);

        deduplicated.push({
          ...toProduct({
            ...row.product,
            articleId: row.articleProduct.articleId,
            shortNote: row.articleProduct.shortNote,
            badge: row.articleProduct.badge,
            sortOrder: row.articleProduct.sortOrder,
          }),
          amazonUrl: withTag(row.product.amazonUrl, amazonTag),
          articleTitle: row.articleTitle,
          articleSlug: row.articleSlug,
          articleCategory: row.articleCategory,
        });
        if (deduplicated.length >= targetPool) break;
      }

      if (deduplicated.length >= maxPool || joinedRows.length < 150) {
        if (deduplicated.length === 0) return [];
        const refMs = new Date(newestArticleCreatedAt ?? referenceDate).getTime();
        const msPerDay = 86_400_000;
        const articleEpochDay = Math.floor(refMs / msPerDay);
        const refEpochDay = Math.floor(referenceDate.getTime() / msPerDay);
        const elapsedDays = Math.max(0, refEpochDay - articleEpochDay);
        const offset = (elapsedDays * 3) % deduplicated.length;
        const rotated = [...deduplicated.slice(offset), ...deduplicated.slice(0, offset)];
        return rotated.slice(0, maxPool);
      }
    }
  } catch {
    // Fall back to multi-batch legacy path if article_products table is unavailable
  }

  // Fallback path (pre-migration legacy schemas or heavy duplicate saturation beyond 350 rows)
  seenAsins.clear();
  seenKeys.clear();
  deduplicated.length = 0;

  const pubArticles = await db
    .select({
      id: articles.id,
      title: articles.title,
      slug: articles.slug,
      category: articles.category,
      createdAt: articles.createdAt,
    })
    .from(articles)
    .where(eq(articles.status, "published"))
    .orderBy(desc(articles.createdAt), desc(articles.id));

  if (pubArticles.length === 0) return [];

  const chunkSizes = [30, 80, pubArticles.length];
  let cursor = 0;
  for (const size of chunkSizes) {
    if (deduplicated.length >= targetPool || cursor >= pubArticles.length) break;
    const end = Math.min(pubArticles.length, cursor + size);
    await collectTrendingBatch(db, pubArticles.slice(cursor, end), amazonTag, seenAsins, seenKeys, deduplicated, 72);
    cursor = end;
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
  return rotated.slice(0, maxPool);
}

export async function getTrendingProducts(
  db: import("./db.js").Db,
  amazonTag: string,
  limit = 48,
  referenceDate: Date = new Date(),
  offset = 0,
) {
  const pool = await getTrendingProductsPool(db, amazonTag, 48, referenceDate);
  if (offset === 0 && limit >= pool.length) return pool;
  return pool.slice(offset, offset + limit);
}
