import fs from "node:fs";
import path from "node:path";
import { asc, desc, eq } from "drizzle-orm";
import type { Request, Response } from "express";
import type { Db } from "./db.js";
import { articles, products, siteSettings } from "./schema.js";
import { escapeHtml, log, plainText, withTag } from "./lib.js";
import { productCounts, toArticle, toProduct, toSettings } from "./serializers.js";
import {
  PRIMARY_TAXONOMY,
  findCategoryBySlugOrName,
  matchingCategoryNames,
  parentGroupForCategory,
  slugifyCategory,
  type CategoryDef,
} from "./taxonomy.js";

const DEFAULT_DISCLOSURE =
  "As an Amazon Associate, this site earns from qualifying purchases. Prices and availability are accurate as of the date/time indicated and are subject to change.";

const STATIC_PAGE_DATA: Record<
  "about" | "affiliate-disclosure" | "privacy-policy" | "terms-and-conditions" | "disclaimer",
  {
    title: string;
    metaTitle: string;
    metaDescription: string;
    intro: string;
    sections: { heading: string; paragraphs: string[] }[];
  }
> = {
  about: {
    title: "About Celebrations Stuff",
    metaTitle: "About Us",
    metaDescription:
      "Learn how Celebrations Stuff researches gift guides, kitchen upgrades, home essentials, and Amazon product recommendations.",
    intro:
      "Celebrations Stuff is an independent editorial product discovery and gift-guide publication helping readers choose practical, lasting items for everyday living and meaningful celebrations.",
    sections: [
      {
        heading: "Our Editorial Focus",
        paragraphs: [
          "We publish straightforward buying guides and curated shopping roundups across Home & Living, Gift Guides, Fashion, Beauty, Lifestyle, and Seasonal Finds.",
          "Rather than padding guides with filler, every article highlights clear buying criteria—materials, sizing, ease of maintenance, and who each option suits best—before linking directly to live Amazon listings.",
        ],
      },
      {
        heading: "How We Select Recommendations",
        paragraphs: [
          "Recommendations are selected based on practical utility, verified product specifications, feature-to-price value, and consistent customer feedback signals.",
          "Celebrations Stuff is reader-supported through the Amazon Services LLC Associates Program. When you follow a product link and make a qualifying purchase, we may earn a commission at no additional cost to you.",
        ],
      },
    ],
  },
  "affiliate-disclosure": {
    title: "Affiliate Disclosure",
    metaTitle: "Affiliate Disclosure",
    metaDescription:
      "Full disclosure of how Celebrations Stuff participates in the Amazon Services LLC Associates Program and displays advertisements.",
    intro:
      "Transparency is central to our editorial work. This disclosure explains how Celebrations Stuff is funded and how affiliate links work across the site.",
    sections: [
      {
        heading: "Amazon Associates Program Participation",
        paragraphs: [
          "Celebrations Stuff is a participant in the Amazon Services LLC Associates Program, an affiliate advertising program designed to provide a means for sites to earn advertising fees by advertising and linking to Amazon.com.",
          "As an Amazon Associate, Celebrations Stuff earns from qualifying purchases. Product buttons labeled Check on Amazon include our affiliate tracking tag and take you to Amazon at the exact same price you would pay directly.",
        ],
      },
      {
        heading: "Editorial Independence & Pricing",
        paragraphs: [
          "Commission potential does not dictate editorial placement or buying advice. We link to current Amazon pages so readers can verify live prices, shipping options, and stock availability prior to checkout.",
          "Product prices and availability are accurate as of the date/time indicated on the Amazon listing and are subject to change without notice.",
        ],
      },
      {
        heading: "Display Advertising",
        paragraphs: [
          "Celebrations Stuff may also display advertising provided by Google AdSense or third-party ad networks. Advertisers do not influence our product roundups or editorial content.",
        ],
      },
    ],
  },
  "privacy-policy": {
    title: "Privacy Policy",
    metaTitle: "Privacy Policy",
    metaDescription:
      "How Celebrations Stuff handles anonymous usage metrics, contact form submissions, cookies, and third-party affiliate or ad links.",
    intro:
      "This Privacy Policy describes what information Celebrations Stuff collects when you browse our articles or contact our editorial team.",
    sections: [
      {
        heading: "Information Collected",
        paragraphs: [
          "Browsing: Public readers do not need an account to read Celebrations Stuff. Standard server logs and basic aggregate page-view counts may be recorded to maintain site reliability and understand popular topics.",
          "Contact Form: When you submit a message via the Contact Us page, we store your name, email address, and message solely to read and respond to your inquiry.",
        ],
      },
      {
        heading: "Cookies, Advertising & Outbound Affiliate Links",
        paragraphs: [
          "Third-party advertising partners such as Google AdSense may use cookies to display relevant advertisements. You can manage personalized ad preferences through Google Ads Settings or your browser controls.",
          "Outbound product links redirect to Amazon.com. Once you navigate to Amazon, Amazon's own privacy notice and cookie practices apply.",
        ],
      },
      {
        heading: "Data Requests",
        paragraphs: [
          "You may request deletion of a prior contact message at any time by reaching out via our Contact page.",
        ],
      },
    ],
  },
  "terms-and-conditions": {
    title: "Terms & Conditions",
    metaTitle: "Terms & Conditions",
    metaDescription:
      "Terms governing the use of Celebrations Stuff editorial content, outbound Amazon links, and intellectual property.",
    intro:
      "By accessing or reading Celebrations Stuff, you agree to the following terms and conditions.",
    sections: [
      {
        heading: "Informational Purpose",
        paragraphs: [
          "All articles, buying guides, and product comparisons on Celebrations Stuff are provided for general informational purposes. Product specifications, pricing, and availability on Amazon change frequently; the live Amazon listing controls at purchase.",
          "Content on this website does not constitute medical, legal, financial, or safety certification advice.",
        ],
      },
      {
        heading: "Affiliate Relationships",
        paragraphs: [
          "Outbound product links are affiliate links under the Amazon Associates Program. Qualifying purchases may earn a commission for Celebrations Stuff at no extra cost to you.",
        ],
      },
      {
        heading: "Intellectual Property",
        paragraphs: [
          "Original articles, site copy, and branding belong to Celebrations Stuff. Product trademarks, brand names, and third-party imagery remain the property of their respective owners.",
        ],
      },
    ],
  },
  disclaimer: {
    title: "Disclaimer",
    metaTitle: "Disclaimer",
    metaDescription:
      "Editorial, pricing, product safety, and affiliate disclaimers for Celebrations Stuff.",
    intro:
      "Please review the following disclaimers regarding product pricing, availability, and informational content published on Celebrations Stuff.",
    sections: [
      {
        heading: "Pricing & Availability Accuracy",
        paragraphs: [
          "Any listed prices referenced in guides are illustrative snapshots only. Because Amazon prices, promotions, and inventory change continuously, always verify the current price, seller details, and return policy on Amazon before purchasing.",
        ],
      },
      {
        heading: "No Professional or Manufacturer Warranty",
        paragraphs: [
          "Celebrations Stuff does not manufacture, warehouse, ship, or warrant any products featured in our guides. Product warranties, customer support, and fulfillment are handled by Amazon or the respective brand/manufacturer.",
        ],
      },
      {
        heading: "Affiliate Compensation",
        paragraphs: [
          "Celebrations Stuff participates in the Amazon Services LLC Associates Program. See our Affiliate Disclosure for complete details.",
        ],
      },
    ],
  },
};

function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function renderMarkdownHtml(markdown: string, articleTitle: string): string {
  const blocks = markdown
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  // Skip leading duplicate `## <Article Title>` since H1 already displays the title.
  if (blocks.length > 0 && blocks[0]!.startsWith("## ")) {
    const headingText = blocks[0]!.slice(3).trim().toLowerCase();
    if (headingText === articleTitle.trim().toLowerCase()) {
      blocks.shift();
    }
  }

  return blocks
    .map((block) => {
      if (block.startsWith("### ")) {
        return `<h3>${escapeHtml(block.slice(4))}</h3>`;
      }
      if (block.startsWith("## ")) {
        return `<h2>${escapeHtml(block.slice(3))}</h2>`;
      }
      const lines = block
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length > 0 && lines.every((l) => l.startsWith("- "))) {
        return `<ul>${lines.map((l) => `<li>${escapeHtml(l.slice(2))}</li>`).join("")}</ul>`;
      }
      return `<p>${escapeHtml(block.replace(/\n/g, " "))}</p>`;
    })
    .join("\n");
}

function readShellHtml(clientDist: string): string | null {
  const indexPath = path.join(clientDist, "index.html");
  if (!fs.existsSync(indexPath)) return null;
  return fs.readFileSync(indexPath, "utf8");
}

function injectHeadAndBody(
  shell: string,
  opts: {
    title: string;
    description: string;
    robots: string;
    canonical?: string;
    ogType?: "website" | "article";
    ogImage?: string;
    publishedTime?: string;
    modifiedTime?: string;
    section?: string;
    jsonLd?: { id: string; data: unknown }[];
    bodyHtml: string;
    initialData?: Record<string, unknown>;
  },
): string {
  const fullTitle = opts.title === "Celebrations Stuff" ? opts.title : `${opts.title} | Celebrations Stuff`;
  let html = shell;
  // Remove placeholder title + description + robots + canonical from shell to guarantee zero duplicate tags.
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(fullTitle)}</title>`);
  html = html.replace(/<meta[^>]+name=["']description["'][^>]*>/gi, "");
  html = html.replace(/<meta[^>]+name=["']robots["'][^>]*>/gi, "");
  html = html.replace(/<link[^>]+rel=["']canonical["'][^>]*>/gi, "");

  const headTags: string[] = [
    `<meta name="description" content="${escapeHtml(opts.description)}" data-seo="managed" />`,
    `<meta name="robots" content="${escapeHtml(opts.robots)}" data-seo="managed" />`,
  ];

  if (opts.canonical) {
    headTags.push(`<link rel="canonical" href="${escapeHtml(opts.canonical)}" data-seo="managed" />`);
  }

  headTags.push(
    `<meta property="og:title" content="${escapeHtml(fullTitle)}" data-seo="managed" />`,
    `<meta property="og:description" content="${escapeHtml(opts.description)}" data-seo="managed" />`,
    `<meta property="og:type" content="${opts.ogType ?? "website"}" data-seo="managed" />`,
    `<meta property="og:site_name" content="Celebrations Stuff" data-seo="managed" />`,
  );

  if (opts.canonical) {
    headTags.push(`<meta property="og:url" content="${escapeHtml(opts.canonical)}" data-seo="managed" />`);
  }
  if (opts.ogImage) {
    headTags.push(`<meta property="og:image" content="${escapeHtml(opts.ogImage)}" data-seo="managed" />`);
  }
  if (opts.publishedTime) {
    headTags.push(`<meta property="article:published_time" content="${escapeHtml(opts.publishedTime)}" data-seo="managed" />`);
  }
  if (opts.modifiedTime) {
    headTags.push(`<meta property="article:modified_time" content="${escapeHtml(opts.modifiedTime)}" data-seo="managed" />`);
  }
  if (opts.section) {
    headTags.push(`<meta property="article:section" content="${escapeHtml(opts.section)}" data-seo="managed" />`);
  }

  headTags.push(
    `<meta name="twitter:card" content="${opts.ogImage ? "summary_large_image" : "summary"}" data-seo="managed" />`,
    `<meta name="twitter:title" content="${escapeHtml(fullTitle)}" data-seo="managed" />`,
    `<meta name="twitter:description" content="${escapeHtml(opts.description)}" data-seo="managed" />`,
  );
  if (opts.ogImage) {
    headTags.push(`<meta name="twitter:image" content="${escapeHtml(opts.ogImage)}" data-seo="managed" />`);
  }

  for (const script of opts.jsonLd ?? []) {
    headTags.push(
      `<script type="application/ld+json" data-jsonld="${escapeHtml(script.id)}">${safeJsonLd(script.data)}</script>`,
    );
  }

  html = html.replace("</head>", `    ${headTags.join("\n    ")}\n  </head>`);
  html = html.replace(/<div id="root">[\s\S]*?<\/div>/i, `<div id="root">${opts.bodyHtml}</div>`);
  if (opts.initialData) {
    html = html.replace(
      "</body>",
      `    <script id="__CS_DATA__" type="application/json">${safeJsonLd(opts.initialData)}</script>\n  </body>`,
    );
  }
  return html;
}

function ssrShellLayout(siteName: string, disclosure: string, mainHtml: string): string {
  const navLinks = [
    { label: "Home", href: "/" },
    ...PRIMARY_TAXONOMY.map((g) => ({ label: g.name, href: `/category/${g.slug}/` })),
    { label: "Blog", href: "/blog/" },
  ];
  return `<div class="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
  <header class="border-b border-[var(--border)] bg-[var(--surface)]">
    <div class="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
      <a href="/" class="font-display text-2xl text-[var(--text)]">${escapeHtml(siteName)}</a>
      <nav aria-label="Primary navigation" class="hidden items-center gap-5 lg:flex">
        ${navLinks.map((l) => `<a href="${l.href}" class="text-sm font-medium text-[var(--text-muted)]">${escapeHtml(l.label)}</a>`).join("")}
      </nav>
    </div>
  </header>
  <main class="mx-auto w-full max-w-6xl flex-1 px-4 py-10">${mainHtml}</main>
  <footer class="border-t border-[var(--border)] bg-[var(--footer-bg)] py-8">
    <div class="mx-auto max-w-6xl px-4 text-xs text-[var(--text-muted)]">
      <nav aria-label="Footer navigation" class="mb-4 flex flex-wrap gap-4">
        <a href="/blog/">All Guides</a>
        <a href="/about/">About Us</a>
        <a href="/contact/">Contact Us</a>
        <a href="/affiliate-disclosure/">Affiliate Disclosure</a>
        <a href="/privacy-policy/">Privacy Policy</a>
        <a href="/terms-and-conditions/">Terms &amp; Conditions</a>
        <a href="/disclaimer/">Disclaimer</a>
      </nav>
      <p>${escapeHtml(disclosure)}</p>
    </div>
  </footer>
</div>`;
}

export async function renderSsrPage(
  req: Request,
  res: Response,
  db: Db,
  clientDist: string,
): Promise<void> {
  const shell = readShellHtml(clientDist);
  if (!shell) {
    res.status(503).send("Frontend build missing.");
    return;
  }

  const siteUrl = (process.env.SITE_URL ?? "https://celebrationsstuff.com").replace(/\/$/, "");
  const pathname = req.path;

  // Admin SPA routes — strictly noindex, nofollow + never rely on SSR content.
  if (pathname === "/admin/login" || pathname === "/admin/dashboard") {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Cache-Control", "no-store");
    const html = injectHeadAndBody(shell, {
      title: pathname === "/admin/login" ? "Admin Sign In" : "Admin Dashboard",
      description: "Private administration area.",
      robots: "noindex, nofollow",
      bodyHtml: `<main class="mx-auto max-w-md px-4 py-16"><h1>${
        pathname === "/admin/login" ? "Admin Sign In" : "Admin Dashboard"
      }</h1><p>Loading admin workspace…</p></main>`,
    });
    res.type("text/html").send(html);
    return;
  }

  let settingsRow: typeof siteSettings.$inferSelect | undefined;
  let publishedArticles: (typeof articles.$inferSelect)[] = [];
  let counts = new Map<number, number>();
  try {
    settingsRow = (await db.select().from(siteSettings).limit(1))[0];
    publishedArticles = await db
      .select()
      .from(articles)
      .where(eq(articles.status, "published"))
      .orderBy(desc(articles.createdAt));
    counts = await productCounts(db);
  } catch (err) {
    // Let global handler log diagnostics cleanly, or serve fallback shell for DB outage.
    log("error", "ssr database fetch failed", { path: pathname, error: String(err) });
    const html = injectHeadAndBody(shell, {
      title: "Celebrations Stuff",
      description: "Thoughtful gift guides, verified Amazon picks, and celebration ideas.",
      robots: "noindex, follow",
      bodyHtml: `<main class="mx-auto max-w-4xl px-4 py-16"><h1>Celebrations Stuff</h1><p>Loading editorial content…</p></main>`,
    });
    res.status(503).type("text/html").send(html);
    return;
  }

  const siteName = settingsRow?.siteName ?? "Celebrations Stuff";
  const tagline =
    settingsRow?.tagline ??
    "Thoughtful gift guides, verified Amazon picks, and celebration ideas for life's most special moments.";
  const disclosure = settingsRow?.disclosure ?? DEFAULT_DISCLOSURE;
  const amazonTag = settingsRow?.amazonTag ?? "celebratio0f9-20";

  const serializedSettings = settingsRow
    ? toSettings(settingsRow)
    : {
        siteName,
        tagline,
        amazonTag,
        adsEnabled: true,
        headerAdCode: "",
        sidebarAdCode: "",
        inArticleAdCode: "",
        footerAdCode: "",
        disclosure,
      };
  const serializedArticles = publishedArticles.map((a) => toArticle(a, counts.get(a.id) ?? 0));
  const serializedPopular = [...publishedArticles]
    .sort((a, b) => b.views - a.views)
    .slice(0, 5)
    .map((a) => toArticle(a, counts.get(a.id) ?? 0));
  const baseInitialData = {
    settings: serializedSettings,
    articles: serializedArticles,
    popular: serializedPopular,
  };

  // 1. Homepage: /
  if (pathname === "/") {
    const canonical = `${siteUrl}/`;
    const featured = publishedArticles.filter((a) => a.featured).slice(0, 3);
    const latest = publishedArticles.slice(0, 9);
    const allProds = await db.select().from(products).orderBy(asc(products.sortOrder), asc(products.id));
    const articleMap = new Map(publishedArticles.map((a) => [a.id, a]));
    const featuredProds = allProds
      .filter((p) => articleMap.has(p.articleId))
      .sort((a, b) => {
        const artA = articleMap.get(a.articleId)!;
        const artB = articleMap.get(b.articleId)!;
        if (artA.featured !== artB.featured) return artA.featured ? -1 : 1;
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return artB.views - artA.views || a.id - b.id;
      })
      .slice(0, 6)
      .map((p) => {
        const art = articleMap.get(p.articleId)!;
        return {
          ...toProduct(p),
          amazonUrl: withTag(p.amazonUrl, amazonTag),
          articleTitle: art.title,
          articleSlug: art.slug,
          articleCategory: art.category,
        };
      });
    const mainHtml = `
      <section>
        <h1 class="font-display text-4xl">Thoughtful Buying Guides &amp; Curated Amazon Finds</h1>
        <p class="mt-3 text-lg text-[var(--text-muted)]">${escapeHtml(tagline)}</p>
        <p class="mt-4"><a href="/blog/" class="font-semibold underline">Browse all buying guides</a></p>
      </section>
      ${
        featured.length
          ? `<section class="mt-10"><h2>Featured Guides</h2><ul>${featured
              .map(
                (a) =>
                  `<li><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a> — ${escapeHtml(a.excerpt)}</li>`,
              )
              .join("")}</ul></section>`
          : ""
      }
      <section class="mt-10">
        <h2>Latest Articles</h2>
        <ul>${latest
          .map(
            (a) =>
              `<li><article><h3><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></h3><p>${escapeHtml(a.excerpt)}</p></article></li>`,
          )
          .join("")}</ul>
      </section>`;

    const html = injectHeadAndBody(shell, {
      title: siteName,
      description: tagline,
      robots: "index, follow",
      canonical,
      ogType: "website",
      jsonLd: [
        {
          id: "website",
          data: {
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: siteName,
            url: canonical,
            description: tagline,
            potentialAction: {
              "@type": "SearchAction",
              target: `${siteUrl}/search/?q={search_term_string}`,
              "query-input": "required name=search_term_string",
            },
          },
        },
        {
          id: "organization",
          data: {
            "@context": "https://schema.org",
            "@type": "Organization",
            name: siteName,
            url: canonical,
            logo: `${siteUrl}/favicon.png`,
          },
        },
      ],
      bodyHtml: ssrShellLayout(siteName, disclosure, mainHtml),
      initialData: { ...baseInitialData, featuredProducts: featuredProds },
    });
    res.type("text/html").send(html);
    return;
  }

  // 2. Blog Archive: /blog/
  if (pathname === "/blog/") {
    const canonical = `${siteUrl}/blog/`;
    const descText =
      "Browse all editorial buying guides, gift roundups, kitchen essentials, and curated Amazon recommendations from Celebrations Stuff.";
    const mainHtml = `
      <section>
        <h1 class="font-display text-4xl">All Buying Guides &amp; Articles</h1>
        <p class="mt-3 text-[var(--text-muted)]">${escapeHtml(descText)}</p>
        <ul class="mt-6 space-y-4">
          ${publishedArticles
            .map(
              (a) =>
                `<li><article><h2><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></h2><p>${escapeHtml(a.excerpt)}</p></article></li>`,
            )
            .join("")}
        </ul>
      </section>`;
    const html = injectHeadAndBody(shell, {
      title: "Blog & All Buying Guides",
      description: descText,
      robots: "index, follow",
      canonical,
      jsonLd: [
        {
          id: "collection",
          data: {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: "Blog & All Buying Guides",
            description: descText,
            url: canonical,
          },
        },
        {
          id: "breadcrumbs",
          data: {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
              { "@type": "ListItem", position: 2, name: "Blog", item: canonical },
            ],
          },
        },
      ],
      bodyHtml: ssrShellLayout(siteName, disclosure, mainHtml),
      initialData: baseInitialData,
    });
    res.type("text/html").send(html);
    return;
  }

  // 3. Article Detail: /blog/:slug/
  const blogArticleMatch = pathname.match(/^\/blog\/([^/]+)\/$/);
  if (blogArticleMatch) {
    const slug = decodeURIComponent(blogArticleMatch[1]!);
    const article = publishedArticles.find((a) => a.slug === slug);
    if (!article) {
      renderNotFound(res, shell, siteName, disclosure, siteUrl);
      return;
    }

    const articleProducts = await db
      .select()
      .from(products)
      .where(eq(products.articleId, article.id))
      .orderBy(asc(products.sortOrder), asc(products.id));

    const canonical = `${siteUrl}/blog/${encodeURIComponent(article.slug)}/`;
    const catObj = findCategoryBySlugOrName(article.category);
    const catSlug = catObj?.slug ?? slugifyCategory(article.category);
    const catUrl = `${siteUrl}/category/${catSlug}/`;
    const descText = article.excerpt || plainText(article.content);
    const publishedIso = new Date(article.createdAt).toISOString();
    const updatedIso = new Date(article.updatedAt).toISOString();

    const bodyContent = renderMarkdownHtml(article.content, article.title);
    const relatedRows = publishedArticles
      .filter((a) => a.id !== article.id)
      .sort((a, b) => (b.category === article.category ? 1 : 0) - (a.category === article.category ? 1 : 0))
      .slice(0, 4);
    const serializedDetail = {
      slug: article.slug,
      article: toArticle(article, articleProducts.length),
      products: articleProducts.map((p) => ({ ...toProduct(p), amazonUrl: withTag(p.amazonUrl, amazonTag) })),
      related: relatedRows.map((a) => toArticle(a, counts.get(a.id) ?? 0)),
    };
    const productsHtml = articleProducts.length
      ? `<section class="mt-8"><h2>Recommended Products</h2><ul>${articleProducts
          .map(
            (p) =>
              `<li><h3>${escapeHtml(p.title)}</h3>${p.shortNote ? `<p>${escapeHtml(p.shortNote)}</p>` : ""}${
                p.price ? `<p>Listed Price: ${escapeHtml(p.price)}</p>` : ""
              }<a href="${escapeHtml(withTag(p.amazonUrl, amazonTag))}" target="_blank" rel="sponsored noopener noreferrer">Check on Amazon</a></li>`,
          )
          .join("")}</ul></section>`
      : "";

    const mainHtml = `
      <nav aria-label="Breadcrumb"><ol class="flex gap-2 text-sm"><li><a href="/">Home</a></li><li>/</li><li><a href="/category/${catSlug}/">${escapeHtml(article.category)}</a></li><li>/</li><li>${escapeHtml(article.title)}</li></ol></nav>
      <article class="mt-4">
        <h1 class="font-display text-4xl">${escapeHtml(article.title)}</h1>
        <p class="mt-2 text-sm text-[var(--text-muted)]">Published ${escapeHtml(publishedIso.slice(0, 10))}${
          updatedIso.slice(0, 10) !== publishedIso.slice(0, 10) ? ` · Updated ${escapeHtml(updatedIso.slice(0, 10))}` : ""
        }</p>
        ${article.excerpt ? `<p class="mt-3 text-lg">${escapeHtml(article.excerpt)}</p>` : ""}
        <p class="mt-4 text-xs text-[var(--text-muted)]">${escapeHtml(disclosure)}</p>
        <div class="article-body mt-6">${bodyContent}</div>
        ${productsHtml}
      </article>`;

    const html = injectHeadAndBody(shell, {
      title: article.title,
      description: descText,
      robots: "index, follow",
      canonical,
      ogType: "article",
      ogImage: article.coverImageUrl || undefined,
      publishedTime: publishedIso,
      modifiedTime: updatedIso,
      section: article.category,
      jsonLd: [
        {
          id: "article",
          data: {
            "@context": "https://schema.org",
            "@type": "BlogPosting",
            headline: article.title,
            description: descText,
            url: canonical,
            mainEntityOfPage: canonical,
            ...(article.coverImageUrl ? { image: [article.coverImageUrl] } : {}),
            datePublished: publishedIso,
            dateModified: updatedIso,
            articleSection: article.category,
            author: { "@type": "Organization", name: siteName, url: `${siteUrl}/` },
            publisher: {
              "@type": "Organization",
              name: siteName,
              url: `${siteUrl}/`,
              logo: { "@type": "ImageObject", url: `${siteUrl}/favicon.png` },
            },
          },
        },
        {
          id: "breadcrumbs",
          data: {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
              { "@type": "ListItem", position: 2, name: article.category, item: catUrl },
              { "@type": "ListItem", position: 3, name: article.title, item: canonical },
            ],
          },
        },
      ],
      bodyHtml: ssrShellLayout(siteName, disclosure, mainHtml),
      initialData: { ...baseInitialData, articleDetail: serializedDetail },
    });
    res.type("text/html").send(html);
    return;
  }

  // 4. Category Archive: /category/:slug/
  const categoryMatch = pathname.match(/^\/category\/([^/]+)\/$/);
  if (categoryMatch) {
    const rawSlug = decodeURIComponent(categoryMatch[1]!);
    let catDef: CategoryDef | null = findCategoryBySlugOrName(rawSlug);
    // Support any active DB article category even if not pre-listed in taxonomy.
    if (!catDef) {
      const matchedDbArticle = publishedArticles.find((a) => slugifyCategory(a.category) === rawSlug);
      if (matchedDbArticle) {
        catDef = {
          name: matchedDbArticle.category,
          slug: slugifyCategory(matchedDbArticle.category),
          blurb: `Curated guides and Amazon recommendations in ${matchedDbArticle.category}.`,
        };
      }
    }

    if (!catDef) {
      renderNotFound(res, shell, siteName, disclosure, siteUrl);
      return;
    }

    const matchNames = matchingCategoryNames(catDef);
    const matchingArticles = publishedArticles.filter((a) => matchNames.has(a.category.trim().toLowerCase()));
    const canonical = `${siteUrl}/category/${catDef.slug}/`;
    const isIndexable = matchingArticles.length > 0;
    const robots = isIndexable ? "index, follow" : "noindex, follow";
    if (!isIndexable) {
      res.setHeader("X-Robots-Tag", "noindex, follow");
    }

    const parentGroup = parentGroupForCategory(catDef);
    const breadcrumbItems = [
      { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
      ...(parentGroup && parentGroup.slug !== catDef.slug
        ? [{ "@type": "ListItem", position: 2, name: parentGroup.name, item: `${siteUrl}/category/${parentGroup.slug}/` }]
        : []),
      {
        "@type": "ListItem",
        position: parentGroup && parentGroup.slug !== catDef.slug ? 3 : 2,
        name: catDef.name,
        item: canonical,
      },
    ];

    const mainHtml = `
      <nav aria-label="Breadcrumb"><ol class="flex gap-2 text-sm"><li><a href="/">Home</a></li><li>/</li><li>${escapeHtml(catDef.name)}</li></ol></nav>
      <section class="mt-4">
        <h1 class="font-display text-4xl">${escapeHtml(catDef.name)}</h1>
        <p class="mt-3 text-[var(--text-muted)]">${escapeHtml(catDef.blurb)}</p>
        ${
          matchingArticles.length > 0
            ? `<ul class="mt-6 space-y-4">${matchingArticles
                .map(
                  (a) =>
                    `<li><article><h2><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></h2><p>${escapeHtml(a.excerpt)}</p></article></li>`,
                )
                .join("")}</ul>`
            : `<p class="mt-6">Guides in ${escapeHtml(catDef.name)} are currently in preparation. Explore our <a href="/blog/">all buying guides</a> or <a href="/category/home-and-living/">Home &amp; Living</a>.</p>`
        }
      </section>`;

    const html = injectHeadAndBody(shell, {
      title: `${catDef.name} — Buying Guides & Finds`,
      description: catDef.blurb,
      robots,
      canonical: isIndexable ? canonical : undefined,
      jsonLd: [
        {
          id: "collection",
          data: {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: catDef.name,
            description: catDef.blurb,
            url: canonical,
          },
        },
        {
          id: "breadcrumbs",
          data: {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: breadcrumbItems,
          },
        },
      ],
      bodyHtml: ssrShellLayout(siteName, disclosure, mainHtml),
      initialData: baseInitialData,
    });
    res.type("text/html").send(html);
    return;
  }

  // 5. Search Results: /search/ (always noindex, follow)
  if (pathname === "/search/") {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const qLower = q.toLowerCase();
    const matches = q
      ? publishedArticles.filter(
          (a) =>
            a.title.toLowerCase().includes(qLower) ||
            a.excerpt.toLowerCase().includes(qLower) ||
            a.category.toLowerCase().includes(qLower) ||
            a.tags.toLowerCase().includes(qLower),
        )
      : [];
    res.setHeader("X-Robots-Tag", "noindex, follow");
    const mainHtml = `
      <section>
        <h1 class="font-display text-4xl">${q ? `Search Results for "${escapeHtml(q)}"` : "Search Buying Guides"}</h1>
        <form action="/search/" method="get" class="mt-4">
          <label for="ssr-search">Search guides</label>
          <input id="ssr-search" name="q" value="${escapeHtml(q)}" />
          <button type="submit">Search</button>
        </form>
        ${
          q
            ? `<ul class="mt-6 space-y-3">${matches
                .map((a) => `<li><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></li>`)
                .join("")}</ul>`
            : ""
        }
      </section>`;
    const html = injectHeadAndBody(shell, {
      title: q ? `Search: ${q}` : "Search Guides",
      description: "Search Celebrations Stuff buying guides and curated Amazon finds.",
      robots: "noindex, follow",
      bodyHtml: ssrShellLayout(siteName, disclosure, mainHtml),
      initialData: baseInitialData,
    });
    res.type("text/html").send(html);
    return;
  }

  // 6. Contact Us: /contact/
  if (pathname === "/contact/") {
    const canonical = `${siteUrl}/contact/`;
    const descText =
      "Contact the Celebrations Stuff editorial team with questions about a guide, product suggestion, or site feedback.";
    const mainHtml = `
      <nav aria-label="Breadcrumb"><ol class="flex gap-2 text-sm"><li><a href="/">Home</a></li><li>/</li><li>Contact Us</li></ol></nav>
      <section class="mt-4">
        <h1 class="font-display text-4xl">Contact Us</h1>
        <p class="mt-3 text-[var(--text-muted)]">${escapeHtml(descText)}</p>
      </section>`;
    const html = injectHeadAndBody(shell, {
      title: "Contact Us",
      description: descText,
      robots: "index, follow",
      canonical,
      jsonLd: [
        {
          id: "page",
          data: {
            "@context": "https://schema.org",
            "@type": "ContactPage",
            name: "Contact Us",
            description: descText,
            url: canonical,
          },
        },
        {
          id: "breadcrumbs",
          data: {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
              { "@type": "ListItem", position: 2, name: "Contact Us", item: canonical },
            ],
          },
        },
      ],
      bodyHtml: ssrShellLayout(siteName, disclosure, mainHtml),
      initialData: baseInitialData,
    });
    res.type("text/html").send(html);
    return;
  }

  // 7. Static Editorial / Legal Pages
  const staticSlug = pathname.replace(/^\/|\/$/g, "") as keyof typeof STATIC_PAGE_DATA;
  if (staticSlug in STATIC_PAGE_DATA) {
    const page = STATIC_PAGE_DATA[staticSlug];
    const canonical = `${siteUrl}/${staticSlug}/`;
    const schemaType = staticSlug === "about" ? "AboutPage" : "WebPage";
    const mainHtml = `
      <nav aria-label="Breadcrumb"><ol class="flex gap-2 text-sm"><li><a href="/">Home</a></li><li>/</li><li>${escapeHtml(page.metaTitle)}</li></ol></nav>
      <article class="mt-4">
        <h1 class="font-display text-4xl">${escapeHtml(page.title)}</h1>
        <p class="mt-3 text-lg text-[var(--text-muted)]">${escapeHtml(page.intro)}</p>
        ${page.sections
          .map(
            (s) =>
              `<section class="mt-6"><h2>${escapeHtml(s.heading)}</h2>${s.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}</section>`,
          )
          .join("")}
      </article>`;

    const html = injectHeadAndBody(shell, {
      title: page.metaTitle,
      description: page.metaDescription,
      robots: "index, follow",
      canonical,
      jsonLd: [
        {
          id: "page",
          data: {
            "@context": "https://schema.org",
            "@type": schemaType,
            name: page.title,
            description: page.metaDescription,
            url: canonical,
          },
        },
        {
          id: "breadcrumbs",
          data: {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
              { "@type": "ListItem", position: 2, name: page.metaTitle, item: canonical },
            ],
          },
        },
      ],
      bodyHtml: ssrShellLayout(siteName, disclosure, mainHtml),
      initialData: baseInitialData,
    });
    res.type("text/html").send(html);
    return;
  }

  // 8. Anything else -> genuine HTTP 404!
  renderNotFound(res, shell, siteName, disclosure, siteUrl);
}

function renderNotFound(
  res: Response,
  shell: string,
  siteName: string,
  disclosure: string,
  _siteUrl: string,
): void {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  const mainHtml = `
    <section class="py-12 text-center">
      <h1 class="font-display text-4xl">Page Not Found</h1>
      <p class="mt-3 text-[var(--text-muted)]">The page you are looking for may have moved or no longer exists.</p>
      <p class="mt-6"><a href="/" class="font-semibold underline">Return to Homepage</a> · <a href="/blog/" class="font-semibold underline">Browse All Guides</a></p>
    </section>`;
  const html = injectHeadAndBody(shell, {
    title: "Page Not Found (404)",
    description: "The requested page could not be found on Celebrations Stuff.",
    robots: "noindex, nofollow",
    bodyHtml: ssrShellLayout(siteName, disclosure, mainHtml),
  });
  res.status(404).type("text/html").send(html);
}

