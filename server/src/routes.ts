import { Router, type Request, type Response } from "express";
import { asc, desc, eq } from "drizzle-orm";
import rateLimit from "express-rate-limit";
import bcrypt from "bcrypt";
import { adminUsers, articles, contactMessages, products, sessions, siteSettings } from "./schema.js";
import type { Db } from "./db.js";
import { formatErrorDetails, isValidAmazonUrl, log, slugify, withTag } from "./lib.js";
import { productCounts, toArticle, toMessage, toProduct, toSettings } from "./serializers.js";
import {
  articleInputSchema,
  contactSchema,
  idParamSchema,
  loginSchema,
  parseQueryLimit,
  productInputSchema,
  settingsSchema,
} from "./validation.js";
import {
  clearAuthCookies,
  createSession,
  loadSession,
  newCsrfToken,
  requireAuth,
  requireCsrf,
  setCsrfCookie,
  setSessionCookie,
  verifyPassword,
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
  r.use(async (req, _res, next) => {
    try {
      await loadSession(req as AuthedRequest, db);
    } catch (e) {
      log("warn", "session load failed", formatErrorDetails(e));
    }
    next();
  });

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "rate_limited", message: "Too many login attempts, try again later" } });
    },
  });
  const contactLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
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
    // Constant-time-ish: always run a compare so timing does not reveal existence.
    const hash = admin?.passwordHash ?? "$2b$12$invalidinvalidinvalidinvalidinvalidinvali";
    const valid = await verifyPassword(hash, password);
    if (!admin || !valid) throw new ApiError(401, "invalid_credentials", "Invalid email or password");
    const { id, csrfToken } = await createSession(db, admin.id);
    setSessionCookie(res, id);
    setCsrfCookie(res, csrfToken);
    log("info", "admin login", { adminId: admin.id });
    ok(res, { authenticated: true, user: { id: admin.id, email: admin.email }, admin: { id: admin.id, email: admin.email }, csrfToken });
  });

  r.post("/auth/logout", async (req, res) => {
    const authed = req as AuthedRequest;
    // Delete the session row if we can identify it (best effort).
    if (authed.adminId) {
      await db.delete(sessions).where(eq(sessions.adminId, authed.adminId));
    }
    clearAuthCookies(res);
    ok(res, {});
  });

  r.get("/auth/me", async (req, res) => {
    const authed = req as AuthedRequest;
    if (!authed.adminId) throw new ApiError(401, "unauthorized", "Login required");
    const csrfToken = newCsrfToken();
    setCsrfCookie(res, csrfToken);
    ok(res, { authenticated: true, user: { id: authed.adminId, email: authed.adminEmail }, admin: { id: authed.adminId, email: authed.adminEmail }, csrfToken });
  });

  // ---------- public: settings ----------
  r.get("/settings", async (_req, res) => {
    const s = await ensureSettings(db);
    ok(res, { settings: toSettings(s) });
  });

  // ---------- public: featured products (real DB picks for homepage) ----------
  r.get("/featured-products", async (req, res) => {
    const limit = Math.min(24, parseQueryLimit(req.query.limit, 8));
    const tag = await getAmazonTag(db);
    const pubArticles = await db
      .select()
      .from(articles)
      .where(eq(articles.status, "published"))
      .orderBy(desc(articles.featured), desc(articles.views), desc(articles.createdAt));
    if (pubArticles.length === 0) {
      ok(res, { products: [] });
      return;
    }
    const articleMap = new Map(pubArticles.map((a) => [a.id, a]));
    const allProds = await db.select().from(products).orderBy(asc(products.sortOrder), asc(products.id));
    const ranked = allProds
      .filter((p) => articleMap.has(p.articleId))
      .sort((a, b) => {
        const artA = articleMap.get(a.articleId)!;
        const artB = articleMap.get(b.articleId)!;
        if (artA.featured !== artB.featured) return artA.featured ? -1 : 1;
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return artB.views - artA.views || a.id - b.id;
      })
      .slice(0, limit)
      .map((p) => {
        const art = articleMap.get(p.articleId)!;
        return {
          ...toProduct(p),
          amazonUrl: withTag(p.amazonUrl, tag),
          articleTitle: art.title,
          articleSlug: art.slug,
          articleCategory: art.category,
        };
      });
    ok(res, { products: ranked });
  });

  // ---------- public: articles ----------
  r.get("/articles", async (req, res) => {
    const limit = parseQueryLimit(req.query.limit);
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const all = await db.select().from(articles).where(eq(articles.status, "published")).orderBy(desc(articles.createdAt));
    const counts = await productCounts(db);
    const categories = [...new Set(all.map((a) => a.category).filter(Boolean))].sort();
    let filtered = all;
    if (category) filtered = filtered.filter((a) => a.category === category);
    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          a.excerpt.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q) ||
          a.tags.toLowerCase().includes(q),
      );
    }
    const popular = [...all].sort((a, b) => b.views - a.views).slice(0, 5);
    ok(res, {
      articles: filtered.slice(0, limit).map((a) => toArticle(a, counts.get(a.id) ?? 0)),
      categories,
      popular: popular.map((a) => toArticle(a, counts.get(a.id) ?? 0)),
    });
  });

  r.get("/articles/:slug", async (req, res) => {
    const slug = req.params.slug;
    const rows = await db.select().from(articles).where(eq(articles.slug, slug)).limit(1);
    const row = rows[0];
    if (!row || row.status !== "published") throw notFound("Article");
    await db.update(articles).set({ views: row.views + 1 }).where(eq(articles.id, row.id));
    const counts = await productCounts(db);
    const tag = await getAmazonTag(db);
    const prods = await db
      .select()
      .from(products)
      .where(eq(products.articleId, row.id))
      .orderBy(asc(products.sortOrder), asc(products.id));
    const siblings = await db
      .select()
      .from(articles)
      .where(eq(articles.status, "published"))
      .orderBy(desc(articles.createdAt));
    const related = siblings
      .filter((a) => a.id !== row.id)
      .sort((a, b) => {
        // Same-category first, then newest (siblings already newest-first;
        // stable sort keeps that order within each group).
        const aScore = a.category === row.category ? 1 : 0;
        const bScore = b.category === row.category ? 1 : 0;
        return bScore - aScore;
      })
      .slice(0, 4);
    ok(res, {
      article: toArticle({ ...row, views: row.views + 1 }, counts.get(row.id) ?? 0),
      products: prods.map((p) => ({ ...toProduct(p), amazonUrl: withTag(p.amazonUrl, tag) })),
      related: related.map((a) => toArticle(a, counts.get(a.id) ?? 0)),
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
    const prods = await db
      .select()
      .from(products)
      .where(eq(products.articleId, row.id))
      .orderBy(asc(products.sortOrder), asc(products.id));
    ok(res, {
      article: toArticle(row, counts.get(row.id) ?? 0),
      products: prods.map((p) => ({ ...toProduct(p), amazonUrl: withTag(p.amazonUrl, tag) })),
    });
  });

  admin.post("/articles", async (req, res) => {
    const parsed = articleInputSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");
    const now = new Date();
    const slug = await uniqueSlug(db, slugify(parsed.data.title));
    const inserted = await db.insert(articles).values({ ...parsed.data, slug, views: 0, createdAt: now, updatedAt: now }).$returningId();
    ok(res, { id: inserted[0]!.id, slug }, 201);
  });

  admin.put("/articles/:id", async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const parsed = articleInputSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");
    const existing = (await db.select().from(articles).where(eq(articles.id, id)).limit(1))[0];
    if (!existing) throw notFound("Article");
    // Featured coexists — saving one never unfeatures another (original rule).
    await db
      .update(articles)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(articles.id, id));
    ok(res, { id, slug: existing.slug });
  });

  admin.delete("/articles/:id", async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    // products are deleted by the FK ON DELETE CASCADE; delete explicitly too
    // so the behaviour holds even if the FK was created without cascade.
    await db.delete(products).where(eq(products.articleId, id));
    await db.delete(articles).where(eq(articles.id, id));
    ok(res, {});
  });

  admin.post("/products", async (req, res) => {
    const parsed = productInputSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation", parsed.error.issues[0]?.message ?? "Invalid input");
    if (!isValidAmazonUrl(parsed.data.amazonUrl))
      throw new ApiError(400, "validation", "amazonUrl must be a valid http(s) Amazon URL");
    const art = (await db.select({ id: articles.id }).from(articles).where(eq(articles.id, parsed.data.articleId)).limit(1))[0];
    if (!art) throw notFound("Article");
    const inserted = await db.insert(products).values({ ...parsed.data, createdAt: new Date() }).$returningId();
    ok(res, { id: inserted[0]!.id }, 201);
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
    await db.update(products).set(parsed.data).where(eq(products.id, id));
    ok(res, { id });
  });

  admin.delete("/products/:id", async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    await db.delete(products).where(eq(products.id, id));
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
