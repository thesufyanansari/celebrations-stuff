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
import { articles } from "./schema.js";
import { escapeHtml, formatErrorDetails, log } from "./lib.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp(): Express {
  const app = express();
  app.set("trust proxy", 1); // Hostinger runs behind a proxy; needed for correct client IPs in rate limits.
  app.disable("x-powered-by");
  app.use(helmet({ contentSecurityPolicy: false })); // CSP is the frontend's job (AdSense inline code); helmet still sets the other headers.
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  // Global rate limit: 300 requests / 15 min per IP.
  app.use(
    "/api/",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 300,
      standardHeaders: "draft-7",
      legacyHeaders: false,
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
      const siteUrl = (process.env.SITE_URL ?? "https://celebrationsstuff.com").replace(/\/$/, "");
      const rows = await db.select().from(articles).where(eq(articles.status, "published")).orderBy(desc(articles.createdAt));
      const cats = [...new Set(rows.map((a) => a.category).filter(Boolean))].sort();
      const urls: { loc: string; lastmod?: string }[] = [
        { loc: `${siteUrl}/` },
        { loc: `${siteUrl}/about` },
        { loc: `${siteUrl}/contact` },
        { loc: `${siteUrl}/privacy` },
        { loc: `${siteUrl}/terms` },
        { loc: `${siteUrl}/disclosure` },
        ...cats.map((c) => ({ loc: `${siteUrl}/category/${encodeURIComponent(c)}` })),
        ...rows.map((a) => ({
          loc: `${siteUrl}/article/${a.slug}`,
          lastmod: new Date(a.updatedAt).toISOString().slice(0, 10),
        })),
      ];
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
        .map((u) => `  <url><loc>${escapeHtml(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}</url>`)
        .join("\n")}\n</urlset>\n`;
      res.type("application/xml").send(xml);
    } catch (e) {
      log("error", "sitemap failed", formatErrorDetails(e));
      res.status(500).type("application/xml").send(`<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>`);
    }
  });

  app.get("/robots.txt", (_req, res) => {
    const siteUrl = (process.env.SITE_URL ?? "https://celebrationsstuff.com").replace(/\/$/, "");
    res.type("text/plain").send(
      `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/admin\nDisallow: /api/auth\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
    );
  });

  // ---------- static frontend + prerender + SPA fallback ----------
  const clientDist = findClientDist();
  // Prerender snapshots live in app-root/prerender/ (shipped in the ZIP and
  // never wiped by `vite build`); client/dist/prerender is a fallback copy.
  const appRoot = path.resolve(__dirname, "../../..");
  const prerenderCandidates = [
    process.env.PRERENDER_DIR,
    path.join(appRoot, "prerender"),
    clientDist ? path.join(clientDist, "prerender") : null,
  ].filter(Boolean) as string[];
  const prerenderDir = prerenderCandidates.find((d) => fs.existsSync(path.join(d, "..")) && fs.existsSync(d)) ?? prerenderCandidates[1] ?? null;

  const BOT_RE = /bot|crawler|spider|facebookexternalhit|twitterbot|linkedinbot|slackbot|telegrambot|googlebot|bingbot|duckduckbot|yandexbot|baiduspider|applebot/i;

  if (clientDist) {
    // Prerendered article HTML to bots only (see server/src/prerender.ts).
    // Human visitors always get the SPA shell, which hydrates normally.
    app.get("/article/:slug", (req, res, next) => {
      const ua = req.get("user-agent") ?? "";
      if (!BOT_RE.test(ua) || !prerenderDir) return next();
      const file = path.join(prerenderDir, req.params.slug, "index.html");
      if (fs.existsSync(file)) return res.sendFile(file);
      return next();
    });
    app.use(express.static(clientDist, { index: false, maxAge: "1h" }));
    // Express 5's /*splat does not match the bare "/" path, so serve the
    // homepage explicitly — without this the site root 404s as JSON.
    app.get("/", (_req, res, next) => {
      const index = path.join(clientDist, "index.html");
      if (fs.existsSync(index)) return res.sendFile(index);
      return next();
    });
    app.get("/*splat", (req, res, next) => {
      if (req.path.startsWith("/api")) return next();
      const index = path.join(clientDist, "index.html");
      if (fs.existsSync(index)) return res.sendFile(index);
      return next();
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
  if (!process.env.SESSION_SECRET && process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET is required in production");
  }
  if (!process.env.SESSION_SECRET) {
    log("warn", "SESSION_SECRET not set — using an ephemeral dev secret; sessions will not survive restarts");
    process.env.SESSION_SECRET = `dev-only-${Date.now()}`;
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
