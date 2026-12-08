import compression from "compression";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { asc, desc, eq } from "drizzle-orm";
import { getDb, closeDb, verifyDbConnection } from "./db.js";
import { createApiRouter, ApiError } from "./routes.js";
import { getSessionSecret } from "./auth.js";
import { getOrComputeApi } from "./cache.js";
import { getPublishedCategoryStats } from "./serializers.js";
import { handleMediaImage } from "./media.js";
import { articles } from "./schema.js";
import { escapeHtml, formatErrorDetails, log } from "./lib.js";
import { renderSsrPage } from "./ssr.js";
import {
  PRIMARY_TAXONOMY,
  findCategoryBySlugOrName,
  matchingCategoryNames,
  resolveLegacyCategoryRedirect,
  slugifyCategory,
} from "./taxonomy.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp(): Express {
  const app = express();
  // Trust internal reverse proxy hops (Hostinger Nginx & loopback) so client IP is accurately extracted
  app.set("trust proxy", "loopback, linklocal, uniquelocal");
  app.disable("x-powered-by");
  app.use(helmet({ contentSecurityPolicy: false })); // CSP is the frontend's job (AdSense inline code); helmet still sets the other headers.
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        if (req.path.startsWith("/api/media/")) return false;
        return compression.filter(req, res);
      },
    }),
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  // First-party cached/resized cover media endpoint (exempt from API rate limits).
  app.get("/api/media/image", (req, res, next) => {
    void handleMediaImage(req, res).catch(next);
  });

  // Global rate limit: 300 requests / 15 min per IP (excluding media tiles).
  app.use(
    "/api/",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 300,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      validate: { trustProxy: false },
      skip: (req) => req.path.startsWith("/media/"),
      handler: (_req, res) => {
        res.status(429).json({ error: { code: "rate_limited", message: "Too many requests, try again later" } });
      },
    }),
  );

  const db = getDb();
  app.use("/api", createApiRouter(db));

  // ---------- SEO: sitemap / robots / health (outside /api) ----------
  app.get("/api/health", (_req, res) => res.json({ ok: true, status: "ok" }));

  app.get("/sitemap.xml", async (_req, res) => {
    try {
      const xml = await getOrComputeApi("sitemap.xml", async () => {
        const siteUrl = (process.env.SITE_URL ?? "https://celebrationsstuff.com").replace(/\/$/, "");
        const rows = await db
          .select({ slug: articles.slug, category: articles.category, updatedAt: articles.updatedAt })
          .from(articles)
          .where(eq(articles.status, "published"))
          .orderBy(desc(articles.updatedAt));
        const latestMod = rows[0] ? new Date(rows[0].updatedAt).toISOString().slice(0, 10) : undefined;

        const urlMap = new Map<string, string | undefined>();
        const addUrl = (pathSuffix: string, lastmod?: string) => {
          const loc = `${siteUrl}${pathSuffix}`;
          if (!urlMap.has(loc)) urlMap.set(loc, lastmod);
        };

        addUrl("/", latestMod);
        addUrl("/blog/", latestMod);
        addUrl("/about/");
        addUrl("/contact/");
        addUrl("/affiliate-disclosure/");
        addUrl("/privacy-policy/");
        addUrl("/terms-and-conditions/");
        addUrl("/disclaimer/");

        for (const group of PRIMARY_TAXONOMY) {
          const groupMatch = matchingCategoryNames({ name: group.name, slug: group.slug, blurb: group.blurb });
          const groupRows = rows.filter((a) => groupMatch.has(a.category.trim().toLowerCase()));
          if (groupRows.length > 0) {
            addUrl(`/category/${group.slug}/`, new Date(groupRows[0]!.updatedAt).toISOString().slice(0, 10));
          }
          for (const sub of group.subcategories) {
            const subRows = rows.filter((a) => a.category.trim().toLowerCase() === sub.name.toLowerCase());
            if (subRows.length > 0) {
              addUrl(`/category/${sub.slug}/`, new Date(subRows[0]!.updatedAt).toISOString().slice(0, 10));
            }
          }
        }
        for (const row of rows) {
          const cat = row.category.trim();
          if (!cat) continue;
          const legacyTarget = resolveLegacyCategoryRedirect(cat);
          if (legacyTarget === "/blog/") continue;
          if (legacyTarget && legacyTarget.startsWith("/category/")) {
            addUrl(legacyTarget, new Date(row.updatedAt).toISOString().slice(0, 10));
            continue;
          }
          const found = findCategoryBySlugOrName(cat);
          const slug = found?.slug ?? slugifyCategory(cat);
          if (slug) {
            addUrl(`/category/${slug}/`, new Date(row.updatedAt).toISOString().slice(0, 10));
          }
        }

        for (const a of rows) {
          addUrl(`/blog/${encodeURIComponent(a.slug)}/`, new Date(a.updatedAt).toISOString().slice(0, 10));
        }

        const entries = [...urlMap.entries()].slice(0, 50_000);
        return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries
          .map(([loc, lastmod]) => `  <url><loc>${escapeHtml(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`)
          .join("\n")}\n</urlset>\n`;
      });
      res.setHeader("Cache-Control", "public, max-age=300, must-revalidate");
      res.type("application/xml").send(xml);
    } catch (e) {
      log("error", "sitemap failed", formatErrorDetails(e));
      res.status(500).type("application/xml").send(`<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>`);
    }
  });

  app.get("/robots.txt", (_req, res) => {
    const siteUrl = (process.env.SITE_URL ?? "https://celebrationsstuff.com").replace(/\/$/, "");
    res.type("text/plain").send(
      [
        "User-agent: *",
        "Allow: /",
        "Disallow: /admin",
        "Disallow: /admin/",
        "Disallow: /api/admin/",
        "Disallow: /api/auth/",
        "Disallow: /search/",
        "",
        `Sitemap: ${siteUrl}/sitemap.xml`,
        "",
      ].join("\n"),
    );
  });

  // ---------- static frontend + single-hop 301 redirects + SSR + 404 ----------
  const clientDist = findClientDist();

  if (clientDist) {
    const assetsDir = path.join(clientDist, "assets");
    if (fs.existsSync(assetsDir)) {
      app.use("/assets", express.static(assetsDir, { maxAge: "1y", immutable: true }));
    }
    const fontsDir = path.join(clientDist, "fonts");
    if (fs.existsSync(fontsDir)) {
      app.use("/fonts", express.static(fontsDir, { maxAge: "1y", immutable: true }));
    }
    app.use(express.static(clientDist, { index: false, maxAge: "1d" }));

    const STATIC_REDIRECTS: Record<string, string> = {
      "/blog": "/blog/",
      "/search": "/search/",
      "/about": "/about/",
      "/contact": "/contact/",
      "/disclosure": "/affiliate-disclosure/",
      "/disclosure/": "/affiliate-disclosure/",
      "/affiliate-disclosure": "/affiliate-disclosure/",
      "/privacy": "/privacy-policy/",
      "/privacy/": "/privacy-policy/",
      "/privacy-policy": "/privacy-policy/",
      "/terms": "/terms-and-conditions/",
      "/terms/": "/terms-and-conditions/",
      "/terms-and-conditions": "/terms-and-conditions/",
      "/disclaimer": "/disclaimer/",
      "/admin": "/admin/dashboard",
      "/admin/": "/admin/dashboard",
      "/admin/login/": "/admin/login",
      "/admin/dashboard/": "/admin/dashboard",
    };

    const buildWithoutPageOne = (targetPath: string, rawUrl: string): string => {
      const qIdx = rawUrl.indexOf("?");
      if (qIdx === -1) return targetPath;
      const params = new URLSearchParams(rawUrl.slice(qIdx + 1));
      if (params.get("page") === "1") {
        params.delete("page");
      }
      const nextQs = params.toString();
      return nextQs ? `${targetPath}?${nextQs}` : targetPath;
    };

    app.use(async (req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      if (req.path.startsWith("/api")) return next();
      const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";

      // Normalize ?page=1 on blog and category archives directly to clean canonical URL (single-hop 301).
      if ((req.path === "/blog" || req.path === "/blog/") && req.query.page === "1") {
        res.redirect(301, buildWithoutPageOne("/blog/", req.url));
        return;
      }

      const staticTarget = STATIC_REDIRECTS[req.path];
      if (staticTarget && staticTarget !== req.path) {
        res.redirect(301, `${staticTarget}${qs}`);
        return;
      }

      // Legacy /article/<slug> -> 301 /blog/<slug>/
      const legacyArticle = req.path.match(/^\/article\/([^/]+)\/?$/);
      if (legacyArticle) {
        const encodedSlug = encodeURIComponent(decodeURIComponent(legacyArticle[1]!));
        res.redirect(301, `/blog/${encodedSlug}/${qs}`);
        return;
      }

      // Missing trailing slash on /blog/<slug> -> 301 /blog/<slug>/
      const noSlashBlog = req.path.match(/^\/blog\/([^/]+)$/);
      if (noSlashBlog) {
        const encodedSlug = encodeURIComponent(decodeURIComponent(noSlashBlog[1]!));
        res.redirect(301, `/blog/${encodedSlug}/${qs}`);
        return;
      }

      // Category normalization / legacy category redirects + ?page=1 normalization -> 301 /category/<slug>/
      const catPath = req.path.match(/^\/category\/([^/]+)(\/?)$/);
      if (catPath) {
        let rawParam = catPath[1]!;
        try {
          rawParam = decodeURIComponent(rawParam);
        } catch {
          // keep raw param if malformed percent-encoding
        }
        let targetPath = resolveLegacyCategoryRedirect(rawParam);
        if (!targetPath) {
          // Check if a published DB article uses this category name/slug.
          try {
            const slugCandidate = slugifyCategory(rawParam);
            const stats = await getOrComputeApi("server:pub-category-stats", () => getPublishedCategoryStats(db));
            const matched = stats.activeCategories.find((c) => slugifyCategory(c) === slugCandidate);
            if (matched) targetPath = `/category/${slugCandidate}/`;
          } catch {
            // Defer DB failures to SSR/error handling.
          }
        }
        if (targetPath && (targetPath !== req.path || req.query.page === "1")) {
          res.redirect(301, buildWithoutPageOne(targetPath, req.url));
          return;
        }
        if (req.query.page === "1" && req.path.endsWith("/")) {
          res.redirect(301, buildWithoutPageOne(req.path, req.url));
          return;
        }
      }

      return next();
    });

    app.get("/", (req, res, next) => {
      void renderSsrPage(req, res, db, clientDist).catch(next);
    });
    app.get("/*splat", (req, res, next) => {
      if (req.path.startsWith("/api")) return next();
      void renderSsrPage(req, res, db, clientDist).catch(next);
    });
  } else {
    log("warn", "client/dist not found — serving API only", { checked: CLIENT_DIST_CANDIDATES });
  }

  // ---------- 404 + centralized error handler ----------
  app.use((_req, res) => {
    res.status(404).json({ error: { code: "not_found", message: "Not found" } });
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: { code: "validation", message: "Invalid JSON body" } });
      return;
    }
    log("error", "unhandled error", {
      method: req.method,
      path: req.originalUrl.split("?")[0],
      ...formatErrorDetails(err),
    });
    res.status(500).json({ error: { code: "internal", message: "Internal server error" } });
  });

  return app;
}

export const CLIENT_DIST_CANDIDATES = [
  process.env.CLIENT_DIST,
  path.resolve(__dirname, "../../client/dist"),
  path.resolve(__dirname, "../../../client/dist"),
  path.resolve(__dirname, "../../frontend/dist"),
  path.resolve(__dirname, "../client/dist"),
].filter(Boolean) as string[];

function findClientDist(): string | null {
  for (const c of CLIENT_DIST_CANDIDATES) {
    if (c && fs.existsSync(path.join(c, "index.html"))) return c;
  }
  return null;
}

// Temporary startup DB connectivity check (non-public; logs SELECT 1 result only).
async function runStartupDbCheck(): Promise<void> {
  const result = await verifyDbConnection();
  if (result.ok) {
    log("info", "startup database check succeeded", { db: result.summary });
  } else {
    log("error", "startup database check failed", {
      db: result.summary,
      ...formatErrorDetails(result.error),
    });
  }
}

export async function startServer(): Promise<void> {
  // Auto-load environment files if present (.env, .env.local, .env.production)
  const loadEnv = (process as unknown as { loadEnvFile?: (path: string) => void }).loadEnvFile;
  if (typeof loadEnv === "function") {
    for (const envFile of [".env", ".env.local", ".env.production"]) {
      const envPath = path.resolve(process.cwd(), envFile);
      if (fs.existsSync(envPath)) {
        try {
          loadEnv(envPath);
        } catch {
          // Ignore parse errors on optional env files
        }
      }
    }
  }

  // Ensure stable session secret is initialized across restarts and deployments
  const stableSecret = getSessionSecret();
  if (!stableSecret || stableSecret.length < 32) {
    throw new Error("Failed to initialize a secure, persistent session secret");
  }

  const parsedPort = Number(process.env.PORT);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
  const app = createApp();
  const server = app.listen(port, "0.0.0.0", () => {
    log("info", "celebrations-stuff listening", { port, env: process.env.NODE_ENV ?? "development" });
    void runStartupDbCheck();
  });

  const shutdown = async (signal: string) => {
    log("info", "shutting down", { signal });
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

function isDirectRun(metaUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return metaUrl === pathToFileURL(fs.realpathSync(entry)).href;
  } catch {
    return metaUrl === pathToFileURL(path.resolve(entry)).href;
  }
}

// Only run when executed directly (not when imported by tests or root server.js).
if (isDirectRun(import.meta.url)) {
  startServer().catch((e) => {
    log("error", "startup failed", formatErrorDetails(e));
    process.exit(1);
  });
}
