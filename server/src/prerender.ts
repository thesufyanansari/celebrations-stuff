/**
 * Prerender — build-time script (`npm run prerender`).
 *
 * Fetches published articles + products from MySQL and writes one static
 * HTML snapshot per article under <client/dist>/prerender/<slug>/index.html
 * with title / meta description / canonical / Open Graph / Twitter Card /
 * JSON-LD (Article + BreadcrumbList) injected.
 *
 * SERVING POLICY (documented choice): the server serves a prerendered file
 * ONLY to bot/crawler User-Agents (see server.ts BOT_RE). Human visitors
 * always get the React SPA shell, which mounts and hydrates normally.
 * Rationale: serving the snapshot to everyone would require the SPA to
 * hydrate over server-rendered markup it did not produce (React 19 would
 * discard/replace it, and any markup drift would cause hydration warnings);
 * bots-only keeps the human path identical to the original app while giving
 * crawlers full metadata without JS. If the frontend later adopts SSR,
 * switch server.ts to serve the snapshot to all visitors.
 *
 * Output dir: PRERENDER_DIR, else <backend>/../client/dist/prerender
 * (override for the frontend work dir, e.g. ../frontend/dist/prerender).
 * Requires DATABASE_URL (or DB_* vars) and SITE_URL.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { asc, desc, eq } from "drizzle-orm";
import { getDb, closeDb } from "./db.js";
import { articles, products, siteSettings } from "./schema.js";
import { escapeHtml, log, plainText, withTag } from "./lib.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, "../../.."); // dist/server/src -> backend root
// Primary output: app-root/prerender/ — shipped in the ZIP and never wiped
// by `vite build` (which empties client/dist). A secondary copy is also
// written to client/dist/prerender for local preview parity.
const defaultOut = path.resolve(backendRoot, "prerender");
const secondaryOut = path.resolve(backendRoot, "client/dist/prerender");

function shellHtml(distDir: string): string | null {
  const index = path.join(distDir, "index.html");
  return fs.existsSync(index) ? fs.readFileSync(index, "utf8") : null;
}

export function buildArticleHtml(opts: {
  shell: string | null;
  siteUrl: string;
  siteName: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  coverImageUrl: string;
  category: string;
  tags: string;
  published: string;
  updated: string;
  productList: { title: string; price: string; amazonUrl: string }[];
}): string {
  const { siteUrl, siteName } = opts;
  const url = `${siteUrl}/article/${opts.slug}`;
  const desc = opts.excerpt || plainText(opts.content);
  const meta = [
    `<title>${escapeHtml(opts.title)} | ${escapeHtml(siteName)}</title>`,
    `<meta name="description" content="${escapeHtml(desc)}">`,
    `<link rel="canonical" href="${escapeHtml(url)}">`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:title" content="${escapeHtml(opts.title)}">`,
    `<meta property="og:description" content="${escapeHtml(desc)}">`,
    `<meta property="og:url" content="${escapeHtml(url)}">`,
    opts.coverImageUrl ? `<meta property="og:image" content="${escapeHtml(opts.coverImageUrl)}">` : "",
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escapeHtml(opts.title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(desc)}">`,
  ].join("\n    ");
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: opts.title,
        description: desc,
        image: opts.coverImageUrl || undefined,
        datePublished: opts.published,
        dateModified: opts.updated,
        author: { "@type": "Organization", name: siteName },
        publisher: { "@type": "Organization", name: siteName },
        mainEntityOfPage: url,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
          { "@type": "ListItem", position: 2, name: opts.category, item: `${siteUrl}/category/${encodeURIComponent(opts.category)}` },
          { "@type": "ListItem", position: 3, name: opts.title, item: url },
        ],
      },
    ],
  });
  const body = [
    `<main><article>`,
    `<h1>${escapeHtml(opts.title)}</h1>`,
    `<p>${escapeHtml(desc)}</p>`,
    ...opts.content
      .split(/\n\s*\n/)
      .map((b) => b.trim())
      .filter(Boolean)
      .map((b) =>
        b.startsWith("## ") ? `<h2>${escapeHtml(b.slice(3))}</h2>` : `<p>${escapeHtml(b.replace(/\n/g, " "))}</p>`,
      ),
    opts.productList.length
      ? `<section><h2>Quick Picks</h2><ul>${opts.productList
          .map(
            (p) =>
              `<li><a href="${escapeHtml(p.amazonUrl)}">${escapeHtml(p.title)}</a> — ${escapeHtml(p.price)}</li>`,
          )
          .join("")}</ul></section>`
      : "",
    `</article></main>`,
  ].join("\n");
  const shell = opts.shell;
  if (shell) {
    // Title goes in via the shell's own <title> slot; the rest of the meta
    // is injected before </head> (injecting `meta` whole would duplicate it).
    const metaWithoutTitle = meta.split("\n").slice(1).join("\n");
    let html = shell.replace(/<title>.*?<\/title>/is, meta.split("\n")[0]!);
    html = html.replace("</head>", `    ${metaWithoutTitle}\n    <script type="application/ld+json">${jsonLd}</script>\n  </head>`);
    html = html.replace(/<div id="root">.*?<\/div>/is, `<div id="root">${body}</div>`);
    return html;
  }
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n${meta}\n<script type="application/ld+json">${jsonLd}</script>\n</head>\n<body>\n<div id="root">${body}</div>\n</body>\n</html>\n`;
}

async function main(): Promise<void> {
  const siteUrl = (process.env.SITE_URL ?? "https://celebrationsstuff.com").replace(/\/$/, "");
  const outDir = process.env.PRERENDER_DIR ?? defaultOut;
  const distDir = path.dirname(outDir);
  const shell = shellHtml(distDir);
  const db = getDb();
  const settings = (await db.select().from(siteSettings).limit(1))[0];
  const siteName = settings?.siteName ?? "Celebrations Stuff";
  const tag = settings?.amazonTag ?? "celebratio0f9-20";
  const rows = await db.select().from(articles).where(eq(articles.status, "published")).orderBy(desc(articles.createdAt));
  let written = 0;
  for (const a of rows) {
    const prods = await db.select().from(products).where(eq(products.articleId, a.id)).orderBy(asc(products.sortOrder), asc(products.id));
    const html = buildArticleHtml({
      shell,
      siteUrl,
      siteName,
      title: a.title,
      slug: a.slug,
      excerpt: a.excerpt,
      content: a.content,
      coverImageUrl: a.coverImageUrl,
      category: a.category,
      tags: a.tags,
      published: new Date(a.createdAt).toISOString(),
      updated: new Date(a.updatedAt).toISOString(),
      productList: prods.map((p) => ({ title: p.title, price: p.price, amazonUrl: withTag(p.amazonUrl, tag) })),
    });
    for (const target of [outDir, secondaryOut]) {
      const dir = path.join(target, a.slug);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "index.html"), html);
    }
    written++;
  }
  log("info", "prerender complete", { written, outDir, shell: Boolean(shell) });
  await closeDb();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(async (e) => {
    log("error", "prerender failed", { error: String(e) });
    await closeDb();
    process.exit(1);
  });
}
