import { Router, type Request, type Response } from "express";
import { and, asc, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import rateLimit from "express-rate-limit";
import bcrypt from "bcrypt";
import { adminUsers, articles, articleProducts, contactMessages, products, sessions, siteSettings } from "./schema.js";
import type { Db } from "./db.js";
import { extractAsin, formatErrorDetails, isValidAmazonUrl, log, slugify, withTag } from "./lib.js";
import {
  getProductsForArticle,
  getTrendingProductsPool,
  productCounts,
  toArticle,
  toMessage,
  toProduct,
  toSettings,
} from "./serializers.js";
import {
  fetchArticleDetailData,
  fetchHomePageData,
  fetchPagedPublicArticles,
} from "./public-data.js";
import { getOrComputeApi, invalidatePublicCache } from "./cache.js";
import {
  articleInputSchema,
  contactSchema,
  idParamSchema,
  linkProductSchema,
  loginSchema,
  parseQueryLimit,
  productInputSchema,
  reorderArticleProductsSchema,
  settingsSchema,
} from "./validation.js";
import {
  SESSION_COOKIE,
  clearAuthCookies,
  createSession,
  loadSession,
  newCsrfToken,
  requireAuth,
  requireCsrf,
  setCsrfCookie,
  setSessionCookie,
  verifyPassword,
  verifySigned,
  type AuthedRequest,
} from "./auth.js";

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const notFound = (what: string) => new ApiError(404, "not_found", `${what} not found`);

async function ensureSettings(db: Db) {
  const rows = await db.select().from(siteSettings).limit(1);
  if (rows[0]) return rows[0];
  await db.insert(siteSettings).values({ id: 1 });
  return (await db.select().from(siteSettings).limit(1))[0]!;
}

async function getAmazonTag(db: Db): Promise<string> {
  return (await ensureSettings(db)).amazonTag;
}

/** Unique slug with -2, -3… suffix, as in the original saveArticle. */
async function uniqueSlug(db: Db, base: string): Promise<string> {
  const taken = new Set((await db.select({ slug: articles.slug }).from(articles)).map((t) => t.slug));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export function createApiRouter(db: Db): Router {
  const r = Router();

  // Resolve the session on every /api request (no-op when no cookie).
  // Passes `res` so rolling session renewal can refresh the cookie and DB expiration.
  r.use(async (req, res, next) => {
    try {
      await loadSession(req as AuthedRequest, res, db);
    } catch (e) {
      log("warn", "session load failed", formatErrorDetails(e));
    }
    next();
  });

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15-minute window
    limit: 5, // 5 failed attempts allowed before lockout
    standardHeaders: "draft-7",
    legacyHeaders: true, // Sends standard Retry-After header
    skipSuccessfulRequests: true, // Successful logins never count against failed-attempt limit
    validate: { trustProxy: false },
    handler: (req, res, _next, options) => {
      const resetTime = (req as unknown as { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
      const retrySeconds = resetTime
        ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
        : Math.ceil(options.windowMs / 1000);
      const retryMinutes = Math.ceil(retrySeconds / 60);

      res.setHeader("Retry-After", String(retrySeconds));
      res.status(429).json({
        error: {
          code: "rate_limited",
          message: `Too many login attempts. Please wait ${retryMinutes} minute${retryMinutes === 1 ? "" : "s"} before trying again.`,
          retryAfter: retrySeconds,
        },
      });
    },
  });
  const contactLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    validate: { trustProxy: false },
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "rate_limited", message: "Too many messages, try again later" } });
    },
  });

  const ok = (res: Response, data: Record<string, unknown>, status = 200) =>
    res.status(status).json({ ok: true, ...data });

  // ---------- health / setup ----------
  r.get("/health", (_req, res) => ok(res, { status: "ok", time: new Date().toISOString() }));

  r.get("/auth/setup-needed", async (_req, res) => {
    const rows = await db.select({ id: adminUsers.id }).from(adminUsers).limit(1);
    ok(res, { setupNeeded: rows.length === 0 });
  });

  // ---------- auth ----------
  r.post("/auth/login", loginLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");
    const { email, password } = parsed.data;
    const rows = await db.select().from(adminUsers).where(eq(adminUsers.email, email.toLowerCase())).limit(1);
    const admin = rows[0];
    const hash = admin?.passwordHash ?? "$2b$12$invalidinvalidinvalidinvalidinvalidinvali";
    const valid = await verifyPassword(hash, password);
    if (!admin || !valid) throw new ApiError(401, "invalid_credentials", "Invalid email or password");

    // Successful login: immediately reset any failed-attempt tracking for this client IP
    try {
      if (req.ip) loginLimiter.resetKey(req.ip);
    } catch {
      // Non-fatal
    }

    const { id, csrfToken } = await createSession(db, admin.id);
    setSessionCookie(res, id, req);
    setCsrfCookie(res, csrfToken, req);
    log("info", "admin login", { adminId: admin.id });
    ok(res, { authenticated: true, user: { id: admin.id, email: admin.email }, admin: { id: admin.id, email: admin.email }, csrfToken });
  });

  r.post("/auth/logout", async (req, res) => {
    const authed = req as AuthedRequest;
    const signed = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (signed) {
      const sessionId = verifySigned(signed);
      if (sessionId) {
        await db.delete(sessions).where(eq(sessions.id, sessionId));
      }
    } else if (authed.adminId) {
      await db.delete(sessions).where(eq(sessions.adminId, authed.adminId));
    }
    clearAuthCookies(res);
    ok(res, {});
  });

  r.get("/auth/me", async (req, res) => {
    const authed = req as AuthedRequest;
    if (!authed.adminId) throw new ApiError(401, "unauthorized", "Login required");
    const csrfToken = newCsrfToken();
    setCsrfCookie(res, csrfToken, req);
    ok(res, { authenticated: true, user: { id: authed.adminId, email: authed.adminEmail }, admin: { id: authed.adminId, email: authed.adminEmail }, csrfToken });
  });

  const utcDayKey = () => new Date().toISOString().slice(0, 10);

  // ---------- public: settings ----------
  r.get("/settings", async (req, res) => {
    const bypass = Boolean(req.cookies?.cs_session);
    const data = bypass
      ? toSettings(await ensureSettings(db))
      : await getOrComputeApi("api:settings", async () => toSettings(await ensureSettings(db)));
    if (!bypass) res.setHeader("Cache-Control", "public, max-age=30, must-revalidate");
    else res.setHeader("Cache-Control", "private, no-store");
    ok(res, { settings: data });
  });

  // ---------- public: homepage route-specific summary payload ----------
  r.get("/home", async (req, res) => {
    const batchLimit = Math.min(48, Math.max(1, parseQueryLimit(req.query.trendingLimit, 6)));
    const bypass = Boolean(req.cookies?.cs_session);
    const key = `api:home:${utcDayKey()}:${batchLimit}`;
    const homeData = bypass
      ? await (async () => {
          const tag = await getAmazonTag(db);
          return fetchHomePageData(db, tag, batchLimit);
        })()
      : await getOrComputeApi(key, async () => {
          const tag = await getAmazonTag(db);
          return fetchHomePageData(db, tag, batchLimit);
        });
    if (!bypass) res.setHeader("Cache-Control", "public, max-age=30, must-revalidate");
    else res.setHeader("Cache-Control", "private, no-store");
    ok(res, homeData);
  });

  // ---------- public: featured products (paginated batches for carousel) ----------
  r.get("/featured-products", async (req, res) => {
    const limit = Math.min(72, Math.max(1, parseQueryLimit(req.query.limit, 12)));
    const rawOffset = typeof req.query.offset === "string" ? Number.parseInt(req.query.offset, 10) : 0;
    const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;
    const bypass = Boolean(req.cookies?.cs_session);
    const pool = bypass
      ? await (async () => {
          const tag = await getAmazonTag(db);
          return getTrendingProductsPool(db, tag, 48);
        })()
      : await getOrComputeApi(`api:trending-pool:${utcDayKey()}`, async () => {
          const tag = await getAmazonTag(db);
          return getTrendingProductsPool(db, tag, 48);
        });
    if (!bypass) res.setHeader("Cache-Control", "public, max-age=60, must-revalidate");
    else res.setHeader("Cache-Control", "private, no-store");
    ok(res, {
      products: pool.slice(offset, offset + limit),
      total: pool.length,
      offset,
      limit,
    });
  });

  // ---------- public: articles (lightweight summaries + pagination, no content) ----------
  r.get("/articles", async (req, res) => {
    const limit = parseQueryLimit(req.query.limit, 12);
    const rawPage = typeof req.query.page === "string" ? Number.parseInt(req.query.page, 10) : 1;
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    const categorySlug = typeof req.query.categorySlug === "string" ? req.query.categorySlug : undefined;
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const bypass = Boolean(req.cookies?.cs_session) || Boolean(search && search.length > 80);

    const key = `api:articles:p=${page}&l=${limit}&c=${encodeURIComponent(category ?? "")}&cs=${encodeURIComponent(categorySlug ?? "")}&s=${encodeURIComponent(search ?? "")}`;
    const result = bypass
      ? await fetchPagedPublicArticles(db, { page, limit, category, categorySlug, search })
      : await getOrComputeApi(key, () => fetchPagedPublicArticles(db, { page, limit, category, categorySlug, search }));

    if (!bypass) res.setHeader("Cache-Control", "public, max-age=30, must-revalidate");
    else res.setHeader("Cache-Control", "private, no-store");
    ok(res, {
      articles: result.articles,
      categories: result.activeCategories,
      popular: [],
      total: result.total,
      totalAll: result.totalAll,
      page: result.page,
      totalPages: result.totalPages,
    });
  });

  r.get("/articles/:slug", async (req, res) => {
    const slug = req.params.slug;
    const bypass = Boolean(req.cookies?.cs_session);
    const detail = bypass
      ? await (async () => {
          const tag = await getAmazonTag(db);
          return fetchArticleDetailData(db, slug, tag, { incrementViews: true });
        })()
      : await getOrComputeApi(`api:article:${slug}`, async () => {
          const tag = await getAmazonTag(db);
          return fetchArticleDetailData(db, slug, tag, { incrementViews: false });
        });
    if (!detail) throw notFound("Article");
    if (!bypass) {
      // Non-blocking view increment even when served from cache
      void db
        .update(articles)
        .set({ views: sql`${articles.views} + 1` })
        .where(eq(articles.id, detail.article.id))
        .catch(() => {});
      res.setHeader("Cache-Control", "public, max-age=30, must-revalidate");
    } else {
      res.setHeader("Cache-Control", "private, no-store");
    }
    ok(res, {
      article: detail.article,
      products: detail.products,
      related: detail.related,
      popular: detail.popular,
      referencedArticles: detail.referencedArticles,
      categories: detail.activeCategories,
    });
  });

  // ---------- public: contact ----------
  r.post("/contact", contactLimiter, async (req, res) => {
    const parsed = contactSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");
    await db.insert(contactMessages).values({ ...parsed.data, createdAt: new Date() });
    ok(res, {});
  });

  // ---------- admin (auth + CSRF on mutations) ----------
  const admin = Router();
  admin.use(requireAuth);
  // CSRF applies to state-changing methods only; GETs are exempt.
  admin.use((req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
    return requireCsrf(req, res, next);
  });

  admin.put("/settings", async (req, res) => {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");
    await ensureSettings(db);
    await db.update(siteSettings).set(parsed.data).where(eq(siteSettings.id, 1));
    invalidatePublicCache();
    ok(res, {});
  });

  admin.get("/articles", async (_req, res) => {
    const rows = await db.select().from(articles).orderBy(desc(articles.createdAt));
    const counts = await productCounts(db);
    ok(res, {
      articles: rows.map((a) => toArticle(a, counts.get(a.id) ?? 0)),
      totalViews: rows.reduce((sum, a) => sum + a.views, 0),
    });
  });

  admin.get("/articles/:id", async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const rows = await db.select().from(articles).where(eq(articles.id, id)).limit(1);
    const row = rows[0];
    if (!row) throw notFound("Article");
    const counts = await productCounts(db);
    const tag = await getAmazonTag(db);
    const prods = await getProductsForArticle(db, row.id);
    ok(res, {
      article: toArticle(row, counts.get(row.id) ?? 0),
      products: prods.map((p) => ({ ...p, amazonUrl: withTag(p.amazonUrl, tag) })),
    });
  });

  admin.post("/articles", async (req, res) => {
    const parsed = articleInputSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");
    const now = new Date();
    const slug = await uniqueSlug(db, slugify(parsed.data.title));
    const inserted = await db.insert(articles).values({ ...parsed.data, slug, views: 0, createdAt: now, updatedAt: now }).$returningId();
    invalidatePublicCache();
    ok(res, { id: inserted[0]!.id, slug }, 201);
  });

  admin.put("/articles/:id", async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const parsed = articleInputSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");
    const existing = (await db.select().from(articles).where(eq(articles.id, id)).limit(1))[0];
    if (!existing) throw notFound("Article");
    await db
      .update(articles)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(articles.id, id));
    invalidatePublicCache();
    ok(res, { id, slug: existing.slug });
  });

  admin.delete("/articles/:id", async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    try {
      await db.delete(articleProducts).where(eq(articleProducts.articleId, id));
    } catch {
      // ignore
    }
    try {
      await db.delete(products).where(eq(products.articleId, id));
    } catch {
      // ignore
    }
    await db.delete(articles).where(eq(articles.id, id));
    invalidatePublicCache();
    ok(res, {});
  });

  // ---------- admin: shared products catalog & article linking ----------

  /** Search the shared product library by title, ASIN, or URL. */
  admin.get("/products", async (req, res) => {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    let queryConditions = undefined;
    if (search) {
      const q = `%${search}%`;
      const searchAsin = extractAsin(search) || search;
      queryConditions = or(
        like(products.title, q),
        like(products.asin, `%${searchAsin}%`),
        like(products.amazonUrl, q),
      );
    }

    let rows: Array<{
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
    }>;

    try {
      rows = queryConditions
        ? await db.select().from(products).where(queryConditions).limit(limit).offset(offset).orderBy(desc(products.id))
        : await db.select().from(products).limit(limit).offset(offset).orderBy(desc(products.id));
    } catch {
      // Pre-migration fallback when `asin` column doesn't exist on `products` yet
      const selectFields = {
        id: products.id,
        articleId: products.articleId,
        title: products.title,
        imageUrl: products.imageUrl,
        price: products.price,
        shortNote: products.shortNote,
        amazonUrl: products.amazonUrl,
        badge: products.badge,
        sortOrder: products.sortOrder,
      };
      const fallbackConditions = search
        ? or(like(products.title, `%${search}%`), like(products.amazonUrl, `%${search}%`))
        : undefined;
      rows = fallbackConditions
        ? await db.select(selectFields).from(products).where(fallbackConditions).limit(limit).offset(offset).orderBy(desc(products.id))
        : await db.select(selectFields).from(products).limit(limit).offset(offset).orderBy(desc(products.id));
    }

    const prodIds = rows.map((p) => p.id);
    const usageCounts = new Map<number, number>();
    if (prodIds.length > 0) {
      try {
        const counts = await db
          .select({
            productId: articleProducts.productId,
            count: sql<number>`count(*)`.as("count"),
          })
          .from(articleProducts)
          .where(inArray(articleProducts.productId, prodIds))
          .groupBy(articleProducts.productId);
        for (const c of counts) {
          usageCounts.set(c.productId, Number(c.count));
        }
      } catch {
        // ignore
      }
    }

    ok(res, {
      products: rows.map((p) => ({
        ...toProduct(p),
        asin: p.asin ?? extractAsin(p.amazonUrl) ?? "",
        usageCount: usageCounts.get(p.id) ?? (p.articleId ? 1 : 0),
      })),
    });
  });

  /** Link an existing product from the shared catalog to an article. */
  admin.post("/articles/:id/products", async (req, res) => {
    const { id: articleId } = idParamSchema.parse(req.params);
    const art = (await db.select({ id: articles.id }).from(articles).where(eq(articles.id, articleId)).limit(1))[0];
    if (!art) throw notFound("Article");

    const parsed = linkProductSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");
    const { productId, shortNote = "", badge = "" } = parsed.data;

    const prod = (await db.select().from(products).where(eq(products.id, productId)).limit(1))[0];
    if (!prod) throw notFound("Product");

    // Check if already linked
    const existingLink = await db
      .select({ id: articleProducts.id })
      .from(articleProducts)
      .where(and(eq(articleProducts.articleId, articleId), eq(articleProducts.productId, productId)))
      .limit(1);

    if (existingLink.length > 0) {
      throw new ApiError(400, "duplicate", "This product is already attached to this article");
    }

    const lastOrder = await db
      .select({ sortOrder: articleProducts.sortOrder })
      .from(articleProducts)
      .where(eq(articleProducts.articleId, articleId))
      .orderBy(desc(articleProducts.sortOrder))
      .limit(1);
    const nextOrder = lastOrder.length > 0 ? lastOrder[0]!.sortOrder + 1 : 0;

    await db.insert(articleProducts).values({
      articleId,
      productId,
      sortOrder: nextOrder,
      shortNote: shortNote || prod.shortNote || "",
      badge: badge || prod.badge || "",
      createdAt: new Date(),
    });

    invalidatePublicCache();
    ok(res, { linked: true, productId, articleId }, 201);
  });

  /** Unlink a product from an article without deleting it from the shared library. */
  admin.delete("/articles/:id/products/:productId", async (req, res) => {
    const articleId = Number(req.params.id);
    const productId = Number(req.params.productId);
    if (!articleId || !productId) throw new ApiError(400, "bad_request", "Invalid article or product ID");

    await db
      .delete(articleProducts)
      .where(and(eq(articleProducts.articleId, articleId), eq(articleProducts.productId, productId)));

    invalidatePublicCache();
    ok(res, { unlinked: true });
  });

  /** Reorder article products and update article-specific notes/badges. */
  admin.put("/articles/:id/products/reorder", async (req, res) => {
    const articleId = Number(req.params.id);
    if (!articleId) throw new ApiError(400, "bad_request", "Invalid article ID");

    const parsed = reorderArticleProductsSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");

    for (const item of parsed.data.items) {
      const updateData: Record<string, unknown> = { sortOrder: item.sortOrder };
      if (item.shortNote !== undefined) updateData.shortNote = item.shortNote;
      if (item.badge !== undefined) updateData.badge = item.badge;

      await db
        .update(articleProducts)
        .set(updateData)
        .where(and(eq(articleProducts.articleId, articleId), eq(articleProducts.productId, item.productId)));
    }

    invalidatePublicCache();
    ok(res, { reordered: true });
  });

  /** Create a new product or attach an existing product if ASIN duplicate is detected. */
  admin.post("/products", async (req, res) => {
    const parsed = productInputSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");
    if (!isValidAmazonUrl(parsed.data.amazonUrl))
      throw new ApiError(400, "validation", "amazonUrl must be a valid http(s) Amazon URL");

    const art = (await db.select({ id: articles.id }).from(articles).where(eq(articles.id, parsed.data.articleId)).limit(1))[0];
    if (!art) throw notFound("Article");

    const asin = extractAsin(parsed.data.amazonUrl);

    // Duplicate ASIN detection in shared catalog
    if (asin) {
      const existingProd = (
        await db.select().from(products).where(eq(products.asin, asin)).limit(1)
      )[0];

      if (existingProd) {
        // Check if already linked to this article
        const alreadyLinked = (
          await db
            .select({ id: articleProducts.id })
            .from(articleProducts)
            .where(and(eq(articleProducts.articleId, parsed.data.articleId), eq(articleProducts.productId, existingProd.id)))
            .limit(1)
        )[0];

        if (alreadyLinked) {
          throw new ApiError(400, "duplicate", `This product (${existingProd.title}) is already attached to this article`);
        }

        // Attach existing product with article-specific notes
        try {
          await db.insert(articleProducts).values({
            articleId: parsed.data.articleId,
            productId: existingProd.id,
            sortOrder: parsed.data.sortOrder,
            shortNote: parsed.data.shortNote || existingProd.shortNote || "",
            badge: parsed.data.badge || existingProd.badge || "",
            createdAt: new Date(),
          });
        } catch {
          // ignore
        }

        if (parsed.data.imageUrl && !existingProd.imageUrl) {
          await db.update(products).set({ imageUrl: parsed.data.imageUrl }).where(eq(products.id, existingProd.id));
        }

        invalidatePublicCache();
        return ok(res, { id: existingProd.id, linkedExisting: true, title: existingProd.title }, 200);
      }
    }

    // Insert brand new product into catalog
    const inserted = await db
      .insert(products)
      .values({
        ...parsed.data,
        asin: asin || undefined,
        createdAt: new Date(),
      })
      .$returningId();
    const newId = inserted[0]!.id;

    // Attach to article
    try {
      await db.insert(articleProducts).values({
        articleId: parsed.data.articleId,
        productId: newId,
        sortOrder: parsed.data.sortOrder,
        shortNote: parsed.data.shortNote,
        badge: parsed.data.badge,
        createdAt: new Date(),
      });
    } catch {
      // fallback
    }

    invalidatePublicCache();
    ok(res, { id: newId }, 201);
  });

  admin.put("/products/:id", async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const parsed = productInputSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");
    if (!isValidAmazonUrl(parsed.data.amazonUrl))
      throw new ApiError(400, "validation", "amazonUrl must be a valid http(s) Amazon URL");
    const existing = (await db.select().from(products).where(eq(products.id, id)).limit(1))[0];
    if (!existing) throw notFound("Product");
    const art = (await db.select({ id: articles.id }).from(articles).where(eq(articles.id, parsed.data.articleId)).limit(1))[0];
    if (!art) throw notFound("Article");

    const asin = extractAsin(parsed.data.amazonUrl) || existing.asin;

    // Update shared catalog details
    await db
      .update(products)
      .set({
        title: parsed.data.title,
        imageUrl: parsed.data.imageUrl,
        price: parsed.data.price,
        shortNote: parsed.data.shortNote,
        amazonUrl: parsed.data.amazonUrl,
        badge: parsed.data.badge,
        asin: asin || undefined,
      })
      .where(eq(products.id, id));

    // Update article-specific details in article_products
    try {
      await db
        .update(articleProducts)
        .set({
          sortOrder: parsed.data.sortOrder,
          shortNote: parsed.data.shortNote,
          badge: parsed.data.badge,
        })
        .where(and(eq(articleProducts.articleId, parsed.data.articleId), eq(articleProducts.productId, id)));
    } catch {
      // ignore
    }

    invalidatePublicCache();
    ok(res, { id });
  });

  admin.delete("/products/:id", async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    try {
      await db.delete(articleProducts).where(eq(articleProducts.productId, id));
    } catch {
      // ignore
    }
    await db.delete(products).where(eq(products.id, id));
    invalidatePublicCache();
    ok(res, {});
  });

  admin.get("/messages", async (_req, res) => {
    const rows = await db.select().from(contactMessages).orderBy(desc(contactMessages.createdAt)).limit(100);
    ok(res, { messages: rows.map(toMessage) });
  });

  admin.delete("/messages/:id", async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    await db.delete(contactMessages).where(eq(contactMessages.id, id));
    ok(res, {});
  });

  r.use("/admin", admin);
  return r;
}

/** bcrypt hash helper shared by the admin-create script (cost 12). */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}
