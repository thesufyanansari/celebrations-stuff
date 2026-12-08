import { and, desc, eq, inArray, like, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "./db.js";
import { articles, siteSettings } from "./schema.js";
import { extractInternalArticleSlugs, withTag } from "./lib.js";
import {
  articleSummaryColumns,
  getProductsForArticle,
  getPublishedCategoryStats,
  getTrendingProductsPool,
  productCounts,
  toArticle,
  toArticleSummary,
  toProduct,
  toSettings,
  type ArticleSummaryRow,
} from "./serializers.js";
import {
  PRIMARY_TAXONOMY,
  findCategoryBySlugOrName,
  matchingCategoryNames,
  slugifyCategory,
  type CategoryDef,
} from "./taxonomy.js";

const DEFAULT_DISCLOSURE =
  "As an Amazon Associate, this site earns from qualifying purchases. Prices and availability are accurate as of the date/time indicated and are subject to change.";

export type SerializedArticleSummary = ReturnType<typeof toArticleSummary>;
export type SerializedSettings = ReturnType<typeof toSettings>;

export async function fetchSettingsOrDefault(db: Db): Promise<SerializedSettings> {
  const row = (await db.select().from(siteSettings).limit(1))[0];
  if (row) return toSettings(row);
  return {
    siteName: "Celebrations Stuff",
    tagline:
      "Thoughtful gift guides, verified Amazon picks, and celebration ideas for life's most special moments.",
    amazonTag: "celebratio0f9-20",
    adsEnabled: true,
    headerAdCode: "",
    sidebarAdCode: "",
    inArticleAdCode: "",
    footerAdCode: "",
    disclosure: DEFAULT_DISCLOSURE,
  };
}

async function hydrateSummaries(db: Db, rows: ArticleSummaryRow[]): Promise<SerializedArticleSummary[]> {
  if (rows.length === 0) return [];
  const hasSqlCount = rows.every((r) => r.productCount !== undefined && r.productCount !== null);
  if (hasSqlCount) {
    return rows.map((r) => toArticleSummary(r));
  }
  const ids = rows.map((r) => r.id);
  const counts = await productCounts(db, ids);
  return rows.map((r) => toArticleSummary(r, counts.get(r.id) ?? 0));
}

export async function fetchHomePageData(db: Db, amazonTag: string, trendingBatchLimit = 6) {
  const homeLivingGroup = PRIMARY_TAXONOMY.find((g) => g.slug === "home-and-living")!;
  const homeLivingNames = [
    ...matchingCategoryNames({
      name: homeLivingGroup.name,
      slug: homeLivingGroup.slug,
      blurb: homeLivingGroup.blurb,
    }),
  ];

  const [
    catStats,
    featuredRows,
    latestCandidates,
    homeLivingRows,
    popularRows,
    trendingPool,
  ] = await Promise.all([
    getPublishedCategoryStats(db),
    db
      .select(articleSummaryColumns)
      .from(articles)
      .where(and(eq(articles.status, "published"), eq(articles.featured, true)))
      .orderBy(desc(articles.createdAt), desc(articles.id))
      .limit(1),
    db
      .select(articleSummaryColumns)
      .from(articles)
      .where(eq(articles.status, "published"))
      .orderBy(desc(articles.createdAt), desc(articles.id))
      .limit(7),
    db
      .select(articleSummaryColumns)
      .from(articles)
      .where(and(eq(articles.status, "published"), inArray(sql`LOWER(TRIM(${articles.category}))`, homeLivingNames)))
      .orderBy(desc(articles.createdAt), desc(articles.id))
      .limit(4),
    db
      .select(articleSummaryColumns)
      .from(articles)
      .where(eq(articles.status, "published"))
      .orderBy(desc(articles.views), desc(articles.createdAt))
      .limit(5),
    getTrendingProductsPool(db, amazonTag, 48),
  ]);

  const featuredRow = featuredRows[0] ?? latestCandidates[0] ?? null;
  const latestRows = featuredRow
    ? latestCandidates.filter((a) => a.id !== featuredRow.id).slice(0, 6)
    : latestCandidates.slice(0, 6);

  // Use SQL-projected productCount directly when present to avoid an extra roundtrip.
  const allHomeRows: ArticleSummaryRow[] = [
    ...(featuredRow ? [featuredRow] : []),
    ...latestRows,
    ...homeLivingRows,
    ...popularRows,
  ];
  const needsFallbackCounts = allHomeRows.some((r) => r.productCount === undefined || r.productCount === null);
  const fallbackCounts = needsFallbackCounts
    ? await productCounts(db, [...new Set(allHomeRows.map((r) => r.id))])
    : new Map<number, number>();

  const categoryCounts: Record<string, number> = {};
  for (const group of PRIMARY_TAXONOMY) {
    const names = matchingCategoryNames({ name: group.name, slug: group.slug, blurb: group.blurb });
    let sum = 0;
    for (const n of names) {
      sum += catStats.countsByCategory.get(n) ?? 0;
    }
    categoryCounts[group.slug] = sum;
  }

  return {
    featuredArticle: featuredRow ? toArticleSummary(featuredRow, fallbackCounts.get(featuredRow.id) ?? 0) : null,
    latestArticles: latestRows.map((r) => toArticleSummary(r, fallbackCounts.get(r.id) ?? 0)),
    homeLivingArticles: homeLivingRows.map((r) => toArticleSummary(r, fallbackCounts.get(r.id) ?? 0)),
    categoryCounts,
    activeCategories: catStats.activeCategories,
    totalArticles: catStats.totalCount,
    popular: popularRows.map((r) => toArticleSummary(r, fallbackCounts.get(r.id) ?? 0)),
    featuredProducts: trendingPool.slice(0, trendingBatchLimit),
    featuredProductsTotal: trendingPool.length,
  };
}

export async function fetchPagedPublicArticles(
  db: Db,
  opts: {
    page?: number;
    limit?: number;
    category?: string;
    categorySlug?: string;
    search?: string;
  },
) {
  const limit = Math.min(500, Math.max(1, opts.limit ?? 12));
  const requestedPage = Math.max(1, opts.page ?? 1);
  const search = opts.search?.trim() || undefined;
  const category = opts.category?.trim() || undefined;
  const categorySlug = opts.categorySlug?.trim() || undefined;

  const catStats = await getPublishedCategoryStats(db);

  let resolvedCatDef: CategoryDef | null = null;
  const conditions: SQL[] = [eq(articles.status, "published")];

  if (categorySlug) {
    resolvedCatDef = findCategoryBySlugOrName(categorySlug);
    if (!resolvedCatDef) {
      const matchedCat = catStats.activeCategories.find((c) => slugifyCategory(c) === categorySlug);
      if (matchedCat) {
        resolvedCatDef = {
          name: matchedCat,
          slug: slugifyCategory(matchedCat),
          blurb: `Curated guides and Amazon recommendations in ${matchedCat}.`,
        };
      }
    }
    if (!resolvedCatDef) {
      return {
        articles: [] as SerializedArticleSummary[],
        activeCategories: catStats.activeCategories,
        total: 0,
        totalAll: catStats.totalCount,
        page: 1,
        totalPages: 1,
        catDef: null,
      };
    }
    const matchNames = [...matchingCategoryNames(resolvedCatDef)];
    conditions.push(inArray(sql`LOWER(TRIM(${articles.category}))`, matchNames));
  } else if (category) {
    conditions.push(eq(sql`LOWER(TRIM(${articles.category}))`, category.toLowerCase()));
  }

  if (search) {
    const q = `%${search}%`;
    const searchCond = or(
      like(articles.title, q),
      like(articles.excerpt, q),
      like(articles.category, q),
      like(articles.tags, q),
      like(articles.content, q),
    );
    if (searchCond) conditions.push(searchCond);
  }

  const whereExpr = conditions.length === 1 ? conditions[0]! : and(...conditions)!;

  const countRow = (
    await db
      .select({ count: sql<number>`count(*)`.as("count") })
      .from(articles)
      .where(whereExpr)
  )[0];
  const total = Number(countRow?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * limit;

  const rows =
    total > 0
      ? await db
          .select(articleSummaryColumns)
          .from(articles)
          .where(whereExpr)
          .orderBy(desc(articles.createdAt), desc(articles.id))
          .limit(limit)
          .offset(offset)
      : [];

  const summaries = await hydrateSummaries(db, rows);

  return {
    articles: summaries,
    activeCategories: catStats.activeCategories,
    total,
    totalAll: catStats.totalCount,
    page,
    totalPages,
    catDef: resolvedCatDef,
  };
}

export async function fetchArticleDetailData(
  db: Db,
  slug: string,
  amazonTag: string,
  opts: { incrementViews?: boolean } = {},
) {
  const rows = await db
    .select()
    .from(articles)
    .where(and(eq(articles.slug, slug), eq(articles.status, "published")))
    .limit(1);
  const row = rows[0];
  if (!row) return null;

  if (opts.incrementViews) {
    // Non-blocking view count bump so DB write doesn't stall response TTFB.
    void db
      .update(articles)
      .set({ views: row.views + 1 })
      .where(eq(articles.id, row.id))
      .catch(() => {});
  }

  const internalSlugs = extractInternalArticleSlugs(row.content);

  const [
    catStats,
    articleProds,
    sameCategoryRelated,
    fallbackLatestRelated,
    popularRows,
    referencedRows,
  ] = await Promise.all([
    getPublishedCategoryStats(db),
    getProductsForArticle(db, row.id),
    db
      .select(articleSummaryColumns)
      .from(articles)
      .where(
        and(
          eq(articles.status, "published"),
          ne(articles.id, row.id),
          eq(sql`LOWER(TRIM(${articles.category}))`, row.category.trim().toLowerCase()),
        ),
      )
      .orderBy(desc(articles.createdAt), desc(articles.id))
      .limit(4),
    db
      .select(articleSummaryColumns)
      .from(articles)
      .where(and(eq(articles.status, "published"), ne(articles.id, row.id)))
      .orderBy(desc(articles.createdAt), desc(articles.id))
      .limit(8),
    db
      .select(articleSummaryColumns)
      .from(articles)
      .where(eq(articles.status, "published"))
      .orderBy(desc(articles.views), desc(articles.createdAt))
      .limit(5),
    internalSlugs.length > 0
      ? db
          .select(articleSummaryColumns)
          .from(articles)
          .where(and(eq(articles.status, "published"), inArray(articles.slug, internalSlugs)))
      : Promise.resolve([] as ArticleSummaryRow[]),
  ]);

  const relatedCombined: ArticleSummaryRow[] = [...sameCategoryRelated];
  const seenRelated = new Set(relatedCombined.map((r) => r.id));
  for (const r of fallbackLatestRelated) {
    if (relatedCombined.length >= 4) break;
    if (!seenRelated.has(r.id)) {
      seenRelated.add(r.id);
      relatedCombined.push(r);
    }
  }

  const allSummaryIds = [
    ...new Set([
      ...relatedCombined.map((r) => r.id),
      ...popularRows.map((r) => r.id),
      ...referencedRows.map((r) => r.id),
    ]),
  ];
  const counts = await productCounts(db, allSummaryIds);

  const effectiveViews = opts.incrementViews ? row.views + 1 : row.views;
  return {
    activeCategories: catStats.activeCategories,
    article: toArticle({ ...row, views: effectiveViews }, articleProds.length),
    products: articleProds.map((p) => ({ ...toProduct(p), amazonUrl: withTag(p.amazonUrl, amazonTag) })),
    related: relatedCombined.map((r) => toArticleSummary(r, counts.get(r.id) ?? 0)),
    popular: popularRows.map((r) => toArticleSummary(r, counts.get(r.id) ?? 0)),
    referencedArticles: referencedRows.map((r) => toArticleSummary(r, counts.get(r.id) ?? 0)),
  };
}
