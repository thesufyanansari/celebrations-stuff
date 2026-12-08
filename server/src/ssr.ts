import fs from "node:fs";
import path from "node:path";
import type { Request, Response } from "express";
import type { Db } from "./db.js";
import { escapeHtml, log, parseArticleSections, plainText, responsiveImageProps, slugToTitleFallback, withTag } from "./lib.js";
import { getPublishedCategoryStats, toProduct } from "./serializers.js";
import {
  fetchArticleDetailData,
  fetchHomePageData,
  fetchPagedPublicArticles,
  fetchSettingsOrDefault,
  type SerializedArticleSummary,
} from "./public-data.js";
import {
  PRIMARY_TAXONOMY,
  parentGroupForCategory,
  type CategoryDef,
} from "./taxonomy.js";
import { getCachedHtml, isRequestCacheablePublic, normalizeSsrCacheKey, setCachedHtml } from "./cache.js";

const BLOG_PAGE_SIZE = 12;
const CATEGORY_PAGE_SIZE = 20;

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
          "As an Amazon Associate, Celebrations Stuff earns from qualifying purchases. Product buttons labeled Buy Now include our affiliate tracking tag and take you to Amazon at the exact same price you would pay directly.",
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

type ProductRow = ReturnType<typeof toProduct>;

function renderResponsiveImgAttrs(url: string, sizes: string, defaultWidth: number): string {
  const props = responsiveImageProps(url, sizes, defaultWidth);
  const parts = [`src="${escapeHtml(props.src)}"`];
  if (props.srcSet) parts.push(`srcset="${escapeHtml(props.srcSet)}"`);
  if (props.sizes) parts.push(`sizes="${escapeHtml(props.sizes)}"`);
  return parts.join(" ");
}

function renderInlineProductHtml(
  prod: {
    id: number;
    title: string;
    imageUrl?: string;
    price?: string;
    shortNote?: string;
    amazonUrl?: string;
    badge?: string;
  },
  amazonTag: string,
  rank?: number,
): string {
  const taggedUrl = withTag(prod.amazonUrl || "", amazonTag);
  const rankHtml = typeof rank === "number"
    ? `<span class="rounded-full bg-[var(--surface)]/95 px-2.5 py-1 text-[11px] font-bold text-[var(--text)] shadow-sm ring-1 ring-[var(--border)]">#${rank}</span>`
    : "";
  const badgeHtml = prod.badge
    ? `<span class="rounded-full bg-[var(--gold-bg)] px-2.5 py-1 text-[11px] font-bold text-[var(--gold-text)] shadow-sm ring-1 ring-amber-200">${escapeHtml(prod.badge)}</span>`
    : "";
  const badgesContainer =
    rankHtml || badgeHtml
      ? `<div class="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">${rankHtml}${badgeHtml}</div>`
      : "";

  const imageHtml = prod.imageUrl
    ? `<img ${renderResponsiveImgAttrs(prod.imageUrl, "(max-width: 640px) 85vw, 360px", 500)} alt="${escapeHtml(prod.title)}" width="400" height="300" loading="lazy" decoding="async" class="h-full w-full object-contain" />`
    : `<div class="flex aspect-[4/3] w-full items-center justify-center bg-[var(--surface-alt)] text-sm font-medium text-[var(--text-muted)]">Product Photo</div>`;

  const priceHtml = prod.price
    ? `<p class="text-xs text-[var(--text-muted)]">Listed price: <strong class="text-base font-bold text-[var(--text)]">${escapeHtml(prod.price)}</strong> <span class="text-[11px]">(subject to change)</span></p>`
    : `<p class="text-xs font-medium text-[var(--text-muted)]">Check live price on Amazon</p>`;

  const ctaHtml = taggedUrl
    ? `<a href="${escapeHtml(taggedUrl)}" target="_blank" rel="sponsored noopener noreferrer" class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[var(--accent-dark)] w-full sm:w-auto">Buy Now <span aria-hidden="true">&rarr;</span></a>`
    : "";

  return `
    <aside aria-label="Product details: ${escapeHtml(prod.title)}" class="not-prose my-7 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
      <div class="flex flex-col sm:flex-row">
        <div class="relative flex aspect-[4/3] w-full items-center justify-center bg-white p-3 sm:w-2/5 sm:shrink-0 sm:border-r sm:border-[var(--border)]">
          ${imageHtml}
          ${badgesContainer}
        </div>
        <div class="flex flex-1 flex-col justify-between p-5 sm:p-6">
          <div>
            <h3 class="font-display text-lg font-bold leading-snug text-[var(--text)] sm:text-xl">${escapeHtml(prod.title)}</h3>
            ${prod.shortNote ? `<p class="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">${escapeHtml(prod.shortNote)}</p>` : ""}
          </div>
          <div class="mt-5 border-t border-[var(--border)] pt-4">
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>${priceHtml}</div>
              <div>${ctaHtml}</div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  `;
}

function replaceInternalUrlsInText(
  text: string,
  articleMapBySlug?: Map<string, Pick<SerializedArticleSummary, "title" | "category" | "coverImageUrl">>,
): string {
  return text.replace(/https?:\/\/(?:www\.)?celebrationsstuff\.com\/blog\/([a-z0-9-]+)\/?/gi, (_, slug) => {
    const cleanSlug = String(slug).toLowerCase();
    const target = articleMapBySlug?.get(cleanSlug);
    const title = target ? target.title : slugToTitleFallback(cleanSlug);
    return `<a href="/blog/${encodeURIComponent(cleanSlug)}/" class="font-bold text-[var(--accent)] hover:underline">${escapeHtml(title)}</a>`;
  });
}

function renderTrendingProductCardHtml(
  p: {
    id: number;
    title: string;
    imageUrl?: string;
    price?: string;
    shortNote?: string;
    amazonUrl?: string;
    badge?: string;
    articleTitle: string;
    articleSlug: string;
  },
  amazonTag: string,
  visibilityClass = "flex",
): string {
  const taggedUrl = withTag(p.amazonUrl ?? "", amazonTag);
  const imageHtml = p.imageUrl
    ? `<img ${renderResponsiveImgAttrs(p.imageUrl, "(max-width: 640px) 85vw, 320px", 500)} alt="${escapeHtml(p.title)}" width="400" height="300" loading="lazy" decoding="async" class="h-full w-full object-contain object-center" />`
    : `<div class="flex h-full w-full items-center justify-center bg-[var(--surface-alt)] text-sm font-medium text-[var(--text-muted)]">Product Photo</div>`;

  const badgeHtml = p.badge
    ? `<span class="absolute left-3 top-3 rounded-full bg-[var(--gold-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--gold-text)] ring-1 ring-amber-200 shadow-sm">${escapeHtml(p.badge)}</span>`
    : "";

  return `
    <article class="${visibilityClass} h-full flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] transition hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-elevated)]">
      <div class="relative flex h-[220px] sm:h-[240px] lg:h-[280px] w-full shrink-0 items-center justify-center border-b border-[var(--border)] bg-white p-3.5 sm:p-4">
        ${imageHtml}
        ${badgeHtml}
      </div>
      <div class="flex flex-1 flex-col p-4 sm:p-5">
        <a href="/blog/${encodeURIComponent(p.articleSlug)}/" class="text-xs font-bold uppercase tracking-[0.08em] text-[var(--accent-soft)] hover:underline line-clamp-1">
          From: ${escapeHtml(p.articleTitle)}
        </a>
        <h3 class="mt-1.5 font-display text-base sm:text-lg font-bold leading-snug line-clamp-3 text-[var(--text)]">
          ${escapeHtml(p.title)}
        </h3>
        ${p.shortNote
      ? `<p class="mt-1.5 line-clamp-2 text-sm leading-relaxed text-[var(--text-muted)]">${escapeHtml(p.shortNote)}</p>`
      : ""
    }
        <div class="mt-auto pt-4">
          ${p.price
      ? `<p class="mb-2 text-xs font-medium text-[var(--text-muted)]">Listed: <strong class="font-bold text-[var(--text)]">${escapeHtml(p.price)}</strong></p>`
      : ""
    }
          <a href="${escapeHtml(taggedUrl)}" target="_blank" rel="sponsored noopener noreferrer" class="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-[var(--accent-dark)]">
            Buy Now <span aria-hidden="true">&rarr;</span>
          </a>
        </div>
      </div>
    </article>
  `;
}

function renderMarkdownHtml(
  markdown: string,
  articleTitle: string,
  articleProducts: ProductRow[] = [],
  amazonTag = "",
  publishedArticlesMap?: Map<string, Pick<SerializedArticleSummary, "title" | "category" | "coverImageUrl">>,
): string {
  const { sections, unassigned } = parseArticleSections(markdown, articleTitle, articleProducts);

  const sectionsHtml = sections
    .map((sec) => {
      const parts: string[] = [];
      if (sec.heading) {
        parts.push(`<h2>${escapeHtml(sec.heading.replace(/^##\s*/, ""))}</h2>`);
      }

      if (sec.isFaq && sec.faqItems && sec.faqItems.length > 0) {
        parts.push(
          `<div class="faq-accordion-group not-prose my-6 space-y-3">${sec.faqItems
            .map(
              (item) => `
            <details class="faq-item group overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] transition hover:border-[var(--border-strong)]">
              <summary class="flex cursor-pointer list-none items-center justify-between gap-4 p-4 font-display text-lg font-bold text-[var(--text)] select-none sm:p-5 [&::-webkit-details-marker]:hidden">
                <span class="leading-snug">${escapeHtml(item.question)}</span>
                <span class="faq-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface-alt)] text-base font-bold text-[var(--text-muted)] group-hover:text-[var(--accent)]" aria-hidden="true">+</span>
              </summary>
              <div class="border-t border-[var(--border)] px-4 py-4 text-base leading-relaxed text-[var(--text-muted)] sm:px-5">
                ${item.answer
                  .split(/\n\s*\n/)
                  .map((p) => `<p class="mb-2 last:mb-0">${replaceInternalUrlsInText(escapeHtml(p.trim()), publishedArticlesMap)}</p>`)
                  .join("")}
              </div>
            </details>`,
            )
            .join("")}</div>`,
        );
        return parts.join("\n");
      }

      if (sec.isRelated && sec.relatedSlugs && sec.relatedSlugs.length > 0) {
        parts.push(
          `<div class="not-prose my-6 grid gap-4 sm:grid-cols-2">${sec.relatedSlugs
            .map((slug) => {
              const target = publishedArticlesMap?.get(slug);
              const title = target ? target.title : slugToTitleFallback(slug);
              const category = target ? target.category : "Buying Guide";
              return `
              <a href="/blog/${encodeURIComponent(slug)}/" class="group flex items-center gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-sm transition hover:border-[var(--border-strong)] hover:shadow-md">
                ${target?.coverImageUrl
                  ? `<img ${renderResponsiveImgAttrs(target.coverImageUrl, "96px", 160)} alt="${escapeHtml(title)}" width="200" height="125" class="aspect-[16/10] w-24 shrink-0 rounded object-cover" loading="lazy" decoding="async" />`
                  : ""
                }
                <div class="min-w-0">
                  <span class="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-soft)]">${escapeHtml(category)}</span>
                  <h3 class="font-display text-base font-bold text-[var(--text)] group-hover:text-[var(--accent)] line-clamp-2">${escapeHtml(title)}</h3>
                </div>
              </a>`;
            })
            .join("")}</div>`,
        );
        return parts.join("\n");
      }

      for (const block of sec.blocks) {
        if (block.startsWith("### ")) {
          parts.push(`<h3>${escapeHtml(block.slice(4))}</h3>`);
          continue;
        }
        const lines = block
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length > 0 && lines.every((l) => l.startsWith("- "))) {
          parts.push(
            `<ul>${lines
              .map(
                (l) =>
                  `<li>${replaceInternalUrlsInText(escapeHtml(l.slice(2)), publishedArticlesMap)}</li>`,
              )
              .join("")}</ul>`,
          );
          continue;
        }
        if (/^Price:\s*/i.test(block)) {
          parts.push(`<p class="text-sm font-medium text-[var(--text-muted)]">${escapeHtml(block)}</p>`);
          continue;
        }
        parts.push(`<p>${replaceInternalUrlsInText(escapeHtml(block.replace(/\n/g, " ")), publishedArticlesMap)}</p>`);
      }
      if (sec.product) {
        parts.push(renderInlineProductHtml(sec.product, amazonTag, sec.rank));
      }
      return parts.join("\n");
    })
    .join("\n");

  const unassignedHtml = unassigned.length
    ? `<section aria-labelledby="additional-picks-heading" class="not-prose mt-10">
        <h2 id="additional-picks-heading" class="font-display border-b border-[var(--border-strong)] pb-3 text-2xl sm:text-3xl">More Recommended Picks (${unassigned.length})</h2>
        <div class="mt-6 flex flex-col gap-6">
          ${unassigned.map((p, i) => renderInlineProductHtml(p, amazonTag, articleProducts.length - unassigned.length + i + 1)).join("\n")}
        </div>
      </section>`
    : "";

  return `${sectionsHtml}\n${unassignedHtml}`;
}

const shellCache = new Map<string, string>();

function readShellHtml(clientDist: string): string | null {
  const cached = shellCache.get(clientDist);
  if (cached) return cached;
  const indexPath = path.join(clientDist, "index.html");
  if (!fs.existsSync(indexPath)) return null;
  let html = fs.readFileSync(indexPath, "utf8");
  // Inline the bundled stylesheet to eliminate the render-blocking external CSS roundtrip.
  html = html.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["'](\/assets\/[^"']+\.css)["'][^>]*>/i,
    (fullTag, hrefPath: string) => {
      try {
        const cssFile = path.join(clientDist, hrefPath.replace(/^\//, ""));
        if (fs.existsSync(cssFile)) {
          const cssText = fs.readFileSync(cssFile, "utf8");
          return `<style>${cssText}</style>`;
        }
      } catch {
        // Fallback to external link tag
      }
      return fullTag;
    },
  );
  shellCache.set(clientDist, html);
  return html;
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
    preloadImage?: { href: string; imageSrcSet?: string; imageSizes?: string };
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
  if (opts.preloadImage) {
    const attrs = [
      `rel="preload"`,
      `as="image"`,
      `href="${escapeHtml(opts.preloadImage.href)}"`,
      opts.preloadImage.imageSrcSet ? `imagesrcset="${escapeHtml(opts.preloadImage.imageSrcSet)}"` : "",
      opts.preloadImage.imageSizes ? `imagesizes="${escapeHtml(opts.preloadImage.imageSizes)}"` : "",
      `fetchpriority="high"`,
    ]
      .filter(Boolean)
      .join(" ");
    headTags.push(`<link ${attrs} />`);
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

function parseStrictPageParam(raw: unknown): number | null {
  if (raw === undefined) return 1;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return null;
  const n = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

function ssrPageNumbers(current: number, total: number): (number | "ellipsis")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set<number>([1, 2, total - 1, total, current - 1, current, current + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out: (number | "ellipsis")[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (prev && p - prev > 1) out.push("ellipsis");
    out.push(p);
    prev = p;
  }
  return out;
}

function renderSsrPagination(basePath: string, page: number, totalPages: number, extraParams: Record<string, string> = {}): string {
  if (totalPages <= 1) return "";
  const buildHref = (p: number) => {
    const params = new URLSearchParams(extraParams);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const links: string[] = [];
  if (page > 1) {
    links.push(`<a href="${escapeHtml(buildHref(page - 1))}" rel="prev" class="rounded-full border border-[var(--border)] px-3.5 py-2 text-sm font-semibold">← Prev</a>`);
  }
  for (const p of ssrPageNumbers(page, totalPages)) {
    if (p === "ellipsis") {
      links.push(`<span class="px-1 text-[var(--text-muted)]" aria-hidden="true">…</span>`);
    } else if (p === page) {
      links.push(`<span aria-current="page" class="rounded-full bg-[var(--accent)] px-3.5 py-2 text-sm font-bold text-white">${p}</span>`);
    } else {
      links.push(`<a href="${escapeHtml(buildHref(p))}" class="rounded-full border border-[var(--border)] px-3.5 py-2 text-sm font-semibold">${p}</a>`);
    }
  }
  if (page < totalPages) {
    links.push(`<a href="${escapeHtml(buildHref(page + 1))}" rel="next" class="rounded-full border border-[var(--border)] px-3.5 py-2 text-sm font-semibold">Next →</a>`);
  }
  return `<nav aria-label="Pagination" class="mt-8 flex flex-wrap items-center justify-center gap-2">${links.join("")}</nav>`;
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
      bodyHtml: `<main class="mx-auto max-w-md px-4 py-16"><h1>${pathname === "/admin/login" ? "Admin Sign In" : "Admin Dashboard"
        }</h1><p>Loading admin workspace…</p></main>`,
    });
    res.type("text/html").send(html);
    return;
  }

  const cacheable = isRequestCacheablePublic(req);
  const cacheKey = cacheable ? normalizeSsrCacheKey(req) : null;

  if (cacheKey) {
    const cached = getCachedHtml(cacheKey);
    if (cached) {
      if (cached.headers) {
        for (const [k, v] of Object.entries(cached.headers)) res.setHeader(k, v);
      }
      res.setHeader("Cache-Control", "public, max-age=30, must-revalidate");
      res.setHeader("X-Cache", "HIT");
      res.status(cached.status).type("text/html").send(cached.html);
      return;
    }
  }

  const sendRendered = (html: string, status = 200, extraHeaders?: Record<string, string>) => {
    if (extraHeaders) {
      for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);
    }
    if (status === 200 && cacheable) {
      if (cacheKey) setCachedHtml(cacheKey, { status, html, headers: extraHeaders });
      res.setHeader("Cache-Control", "public, max-age=30, must-revalidate");
      res.setHeader("X-Cache", "MISS");
    } else {
      res.setHeader("Cache-Control", "private, no-store");
    }
    res.status(status).type("text/html").send(html);
  };

  let serializedSettings: Awaited<ReturnType<typeof fetchSettingsOrDefault>>;
  let prefetchedHome: Awaited<ReturnType<typeof fetchHomePageData>> | null = null;
  try {
    if (pathname === "/") {
      const [s, h] = await Promise.all([
        cacheable ? getCachedSettings(db) : fetchSettingsOrDefault(db),
        fetchHomePageData(db, "", 6),
      ]);
      serializedSettings = s;
      prefetchedHome = {
        ...h,
        featuredProducts: h.featuredProducts.map((p) => ({ ...p, amazonUrl: withTag(p.amazonUrl, s.amazonTag) })),
      };
    } else {
      serializedSettings = cacheable
        ? await getCachedSettings(db)
        : await fetchSettingsOrDefault(db);
    }
  } catch (err) {
    log("error", "ssr database fetch failed", { path: pathname, error: String(err) });
    const html = injectHeadAndBody(shell, {
      title: "Celebrations Stuff",
      description: "Thoughtful gift guides, verified Amazon picks, and celebration ideas.",
      robots: "noindex, follow",
      bodyHtml: `<main class="mx-auto max-w-4xl px-4 py-16"><h1>Celebrations Stuff</h1><p>Loading editorial content…</p></main>`,
    });
    sendRendered(html, 503);
    return;
  }

  const { siteName, tagline, disclosure, amazonTag } = serializedSettings;

  try {
    // 1. Homepage: /
    if (pathname === "/") {
      const canonical = `${siteUrl}/`;
      const homePage = prefetchedHome!;
      const feat = homePage.featuredArticle;
      const featuredSizes = "(max-width: 768px) 100vw, 560px";
      const featuredImgProps = feat?.coverImageUrl ? responsiveImageProps(feat.coverImageUrl, featuredSizes, 800) : null;
      const featuredCoverHtml =
        feat && featuredImgProps
          ? `<a href="/blog/${encodeURIComponent(feat.slug)}/" aria-label="${escapeHtml(feat.title)}" class="block bg-[var(--surface-alt)]"><img ${renderResponsiveImgAttrs(feat.coverImageUrl, featuredSizes, 800)} alt="${escapeHtml(feat.title)}" width="1200" height="750" loading="eager" fetchpriority="high" decoding="async" class="aspect-[16/10] h-full w-full object-cover" /></a>`
          : "";

      const mainHtml = `
        <section class="border-b border-[var(--border)] py-12 text-center sm:py-16">
          <h1 class="font-display mx-auto max-w-3xl text-[38px] leading-[1.08] text-[var(--text)] sm:text-5xl">Thoughtful Buying Guides &amp; Curated Amazon Finds</h1>
          <p class="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-[var(--text-muted)]">${escapeHtml(tagline)}</p>
          <div class="mt-7 flex flex-wrap items-center justify-center gap-3">
            ${feat ? `<a href="/blog/${encodeURIComponent(feat.slug)}/" class="inline-flex min-h-[46px] items-center rounded-full bg-[var(--accent)] px-7 py-3 text-sm font-bold text-white">Read Featured Guide →</a>` : ""}
            <a href="/blog/" class="inline-flex min-h-[46px] items-center rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-7 py-3 text-sm font-bold text-[var(--text)]">Browse All Guides</a>
          </div>
        </section>
        ${feat
          ? `<section class="mt-10" aria-labelledby="featured-heading">
                <h2 id="featured-heading" class="font-display text-2xl sm:text-3xl">Featured Buying Guide</h2>
                <article class="mt-6 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
                  <div class="grid md:grid-cols-2">
                    ${featuredCoverHtml}
                    <div class="flex flex-col justify-center p-6 sm:p-8">
                      <h3 class="mt-3 font-display text-3xl leading-tight sm:text-4xl"><a href="/blog/${encodeURIComponent(feat.slug)}/">${escapeHtml(feat.title)}</a></h3>
                      ${feat.excerpt ? `<p class="mt-3 leading-relaxed text-[var(--text-muted)]">${escapeHtml(feat.excerpt)}</p>` : ""}
                    </div>
                  </div>
                </article>
              </section>`
          : ""
        }
        ${homePage.featuredProducts.length > 0
          ? `<section class="mt-14" aria-labelledby="finds-heading">
                <div class="flex flex-wrap items-baseline justify-between gap-3 border-b border-[var(--border)] pb-3">
                  <div class="flex flex-wrap items-baseline gap-3">
                    <h2 id="finds-heading" class="font-display text-2xl sm:text-3xl">Trending Amazon Finds</h2>
                    <a href="/affiliate-disclosure/" class="text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--accent)] hover:underline">Affiliate disclosure</a>
                  </div>
                </div>
                <div class="mt-7 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  ${homePage.featuredProducts
            .slice(0, 3)
            .map((p, i) => {
              const visibility = i === 0 ? "flex" : i === 1 ? "hidden sm:flex" : "hidden lg:flex";
              return renderTrendingProductCardHtml(p, amazonTag, visibility);
            })
            .join("\n")}
                </div>
              </section>`
          : ""
        }
        <section class="mt-10">
          <h2>Latest Articles</h2>
          <ul>${homePage.latestArticles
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
        ...(featuredImgProps
          ? {
            preloadImage: {
              href: featuredImgProps.src,
              imageSrcSet: featuredImgProps.srcSet,
              imageSizes: featuredImgProps.sizes,
            },
          }
          : {}),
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
        initialData: {
          settings: serializedSettings,
          activeCategories: homePage.activeCategories,
          homePage,
        },
      });
      sendRendered(html, 200);
      return;
    }

    // 2. Blog Archive: /blog/
    if (pathname === "/blog/") {
      const pageNum = parseStrictPageParam(req.query.page);
      if (pageNum === null) {
        renderNotFound(res, shell, siteName, disclosure, siteUrl);
        return;
      }
      const categoryFilter = typeof req.query.category === "string" ? req.query.category.trim() : "";
      const archive = await fetchPagedPublicArticles(db, {
        page: pageNum,
        limit: BLOG_PAGE_SIZE,
        category: categoryFilter || undefined,
      });
      if (pageNum > archive.totalPages) {
        renderNotFound(res, shell, siteName, disclosure, siteUrl);
        return;
      }
      const canonical = archive.page > 1 ? `${siteUrl}/blog/?page=${archive.page}` : `${siteUrl}/blog/`;
      const descText =
        "Browse all editorial buying guides, gift roundups, kitchen essentials, and curated Amazon recommendations from Celebrations Stuff.";
      const mainHtml = `
        <section>
          <h1 class="font-display text-4xl">All Buying Guides &amp; Articles</h1>
          <p class="mt-3 text-[var(--text-muted)]">${escapeHtml(descText)}</p>
          <ul class="mt-6 space-y-4">
            ${archive.articles
          .map(
            (a) =>
              `<li><article><h2><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></h2><p>${escapeHtml(a.excerpt)}</p></article></li>`,
          )
          .join("")}
          </ul>
          ${renderSsrPagination("/blog/", archive.page, archive.totalPages, categoryFilter ? { category: categoryFilter } : {})}
        </section>`;
      const html = injectHeadAndBody(shell, {
        title: archive.page > 1 ? `Blog & All Buying Guides — Page ${archive.page}` : "Blog & All Buying Guides",
        description: descText,
        robots: categoryFilter ? "noindex, follow" : "index, follow",
        canonical: categoryFilter ? undefined : canonical,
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
                { "@type": "ListItem", position: 2, name: "Blog", item: `${siteUrl}/blog/` },
              ],
            },
          },
        ],
        bodyHtml: ssrShellLayout(siteName, disclosure, mainHtml),
        initialData: {
          settings: serializedSettings,
          activeCategories: archive.activeCategories,
          archivePage: {
            articles: archive.articles,
            page: archive.page,
            totalPages: archive.totalPages,
            total: archive.total,
            totalAll: archive.totalAll,
            category: categoryFilter || "all",
          },
        },
      });
      sendRendered(html, 200);
      return;
    }

    // 3. Article Detail: /blog/:slug/
    const blogArticleMatch = pathname.match(/^\/blog\/([^/]+)\/$/);
    if (blogArticleMatch) {
      const slug = decodeURIComponent(blogArticleMatch[1]!);
      const detail = await fetchArticleDetailData(db, slug, amazonTag);
      if (!detail) {
        renderNotFound(res, shell, siteName, disclosure, siteUrl);
        return;
      }

      const { article, products: articleProducts, related, popular, referencedArticles, activeCategories } = detail;
      const canonical = `${siteUrl}/blog/${encodeURIComponent(article.slug)}/`;
      const catObj = parentGroupForCategory({ name: article.category, slug: "", blurb: "" });
      const catSlug =
        catObj?.subcategories.find((s) => s.name.toLowerCase() === article.category.toLowerCase())?.slug ??
        article.category
          .toLowerCase()
          .trim()
          .replace(/&/g, "and")
          .replace(/[^a-z0-9\s-]/g, "")
          .replace(/\s+/g, "-")
          .replace(/-+/g, "-");
      const catUrl = `${siteUrl}/category/${catSlug}/`;
      const descText = article.excerpt || plainText(article.content);
      const publishedIso = article.createdAt;
      const updatedIso = article.updatedAt;

      const referencedMap = new Map(referencedArticles.map((a) => [a.slug, a]));
      const bodyContent = renderMarkdownHtml(article.content, article.title, articleProducts, amazonTag, referencedMap);
      const articleCoverSizes = "(max-width: 1024px) 100vw, 760px";
      const articleCoverProps = article.coverImageUrl
        ? responsiveImageProps(article.coverImageUrl, articleCoverSizes, 800)
        : null;
      const coverHtml = articleCoverProps
        ? `<div class="mt-6 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)]"><img ${renderResponsiveImgAttrs(article.coverImageUrl, articleCoverSizes, 800)} alt="${escapeHtml(article.title)}" width="1200" height="675" loading="eager" fetchpriority="high" decoding="async" class="aspect-[16/9] w-full object-cover" /></div>`
        : "";

      const mainHtml = `
        <nav aria-label="Breadcrumb"><ol class="flex gap-2 text-sm"><li><a href="/">Home</a></li><li>/</li><li><a href="/category/${catSlug}/">${escapeHtml(article.category)}</a></li><li>/</li><li>${escapeHtml(article.title)}</li></ol></nav>
        <article class="mt-4">
          <h1 class="font-display text-4xl">${escapeHtml(article.title)}</h1>
          <p class="mt-2 text-sm text-[var(--text-muted)]">Published ${escapeHtml(publishedIso.slice(0, 10))}${updatedIso.slice(0, 10) !== publishedIso.slice(0, 10) ? ` · Updated ${escapeHtml(updatedIso.slice(0, 10))}` : ""
        }</p>
          ${article.excerpt ? `<p class="mt-3 text-lg">${escapeHtml(article.excerpt)}</p>` : ""}
          <p class="mt-4 text-xs text-[var(--text-muted)]">${escapeHtml(disclosure)}</p>
          ${coverHtml}
          <div class="article-body mt-6">${bodyContent}</div>
          <p class="mt-8 text-xs leading-relaxed text-[var(--text-muted)]">
            ${escapeHtml(disclosure)} <a href="/disclaimer/" class="underline underline-offset-2">Pricing &amp; product disclaimer</a>
          </p>
        </article>`;

      const html = injectHeadAndBody(shell, {
        title: article.title,
        description: descText,
        robots: "index, follow",
        canonical,
        ogType: "article",
        ogImage: article.coverImageUrl || undefined,
        ...(articleCoverProps
          ? {
            preloadImage: {
              href: articleCoverProps.src,
              imageSrcSet: articleCoverProps.srcSet,
              imageSizes: articleCoverProps.sizes,
            },
          }
          : {}),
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
        initialData: {
          settings: serializedSettings,
          activeCategories,
          articleDetail: {
            slug: article.slug,
            article,
            products: articleProducts,
            related,
            popular,
            referencedArticles,
          },
        },
      });
      sendRendered(html, 200);
      return;
    }

    // 4. Category Archive: /category/:slug/
    const categoryMatch = pathname.match(/^\/category\/([^/]+)\/$/);
    if (categoryMatch) {
      const pageNum = parseStrictPageParam(req.query.page);
      if (pageNum === null) {
        renderNotFound(res, shell, siteName, disclosure, siteUrl);
        return;
      }
      const rawSlug = decodeURIComponent(categoryMatch[1]!);
      const catResult = await fetchPagedPublicArticles(db, {
        categorySlug: rawSlug,
        page: pageNum,
        limit: CATEGORY_PAGE_SIZE,
      });

      if (!catResult.catDef || pageNum > catResult.totalPages) {
        renderNotFound(res, shell, siteName, disclosure, siteUrl);
        return;
      }

      const catDef: CategoryDef = catResult.catDef;
      const baseCanonical = `${siteUrl}/category/${catDef.slug}/`;
      const canonical = catResult.page > 1 ? `${baseCanonical}?page=${catResult.page}` : baseCanonical;
      const isIndexable = catResult.total > 0;
      const robots = isIndexable ? "index, follow" : "noindex, follow";
      const extraHeaders = !isIndexable ? { "X-Robots-Tag": "noindex, follow" } : undefined;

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
          item: baseCanonical,
        },
      ];

      const mainHtml = `
        <nav aria-label="Breadcrumb"><ol class="flex gap-2 text-sm"><li><a href="/">Home</a></li><li>/</li><li>${escapeHtml(catDef.name)}</li></ol></nav>
        <section class="mt-4">
          <h1 class="font-display text-4xl">${escapeHtml(catDef.name)}</h1>
          <p class="mt-3 text-[var(--text-muted)]">${escapeHtml(catDef.blurb)}</p>
          ${catResult.articles.length > 0
          ? `<ul class="mt-6 space-y-4">${catResult.articles
            .map(
              (a) =>
                `<li><article><h2><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></h2><p>${escapeHtml(a.excerpt)}</p></article></li>`,
            )
            .join("")}</ul>
                ${renderSsrPagination(`/category/${catDef.slug}/`, catResult.page, catResult.totalPages)}`
          : `<p class="mt-6">Guides in ${escapeHtml(catDef.name)} are currently in preparation. Explore our <a href="/blog/">all buying guides</a> or <a href="/category/home-and-living/">Home &amp; Living</a>.</p>`
        }
        </section>`;

      const html = injectHeadAndBody(shell, {
        title: catResult.page > 1 ? `${catDef.name} — Page ${catResult.page} — Buying Guides & Finds` : `${catDef.name} — Buying Guides & Finds`,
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
              url: baseCanonical,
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
        initialData: {
          settings: serializedSettings,
          activeCategories: catResult.activeCategories,
          categoryPage: {
            slug: catDef.slug,
            catDef,
            articles: catResult.articles,
            page: catResult.page,
            totalPages: catResult.totalPages,
            total: catResult.total,
          },
        },
      });
      sendRendered(html, 200, extraHeaders);
      return;
    }

    // 5. Search Results: /search/ (always noindex, follow)
    if (pathname === "/search/") {
      const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
      const searchResult = await fetchPagedPublicArticles(db, {
        search: q || undefined,
        page: 1,
        limit: q ? 100 : 24,
      });
      const mainHtml = `
        <section>
          <h1 class="font-display text-4xl">${q ? `Search Results for "${escapeHtml(q)}"` : "Search Buying Guides"}</h1>
          <form action="/search/" method="get" class="mt-4">
            <label for="ssr-search">Search guides</label>
            <input id="ssr-search" name="q" value="${escapeHtml(q)}" />
            <button type="submit">Search</button>
          </form>
          ${q
          ? `<ul class="mt-6 space-y-3">${searchResult.articles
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
        initialData: {
          settings: serializedSettings,
          activeCategories: searchResult.activeCategories,
          searchPage: {
            query: q,
            articles: searchResult.articles,
            total: searchResult.total,
          },
        },
      });
      sendRendered(html, 200, { "X-Robots-Tag": "noindex, follow" });
      return;
    }

    // 6. Contact Us: /contact/
    if (pathname === "/contact/") {
      const { activeCategories } = await getPublishedCategoryStats(db);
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
        initialData: { settings: serializedSettings, activeCategories },
      });
      sendRendered(html, 200);
      return;
    }

    // 7. Static Editorial / Legal Pages
    const staticSlug = pathname.replace(/^\/|\/$/g, "") as keyof typeof STATIC_PAGE_DATA;
    if (staticSlug in STATIC_PAGE_DATA) {
      const { activeCategories } = await getPublishedCategoryStats(db);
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
        initialData: { settings: serializedSettings, activeCategories },
      });
      sendRendered(html, 200);
      return;
    }

    // 8. Anything else -> genuine HTTP 404!
    renderNotFound(res, shell, siteName, disclosure, siteUrl);
  } catch (err) {
    log("error", "ssr render failed", { path: pathname, error: String(err) });
    const html = injectHeadAndBody(shell, {
      title: "Celebrations Stuff",
      description: "Thoughtful gift guides, verified Amazon picks, and celebration ideas.",
      robots: "noindex, follow",
      bodyHtml: `<main class="mx-auto max-w-4xl px-4 py-16"><h1>Celebrations Stuff</h1><p>Loading editorial content…</p></main>`,
    });
    sendRendered(html, 503);
  }
}

async function getCachedSettings(db: Db) {
  const { getOrComputeApi } = await import("./cache.js");
  return getOrComputeApi("ssr:settings", () => fetchSettingsOrDefault(db));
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

