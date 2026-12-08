import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type AnchorHTMLAttributes } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, ApiError, type ApiResponse, type Article, type ArticleSummary, type FeaturedProduct, type HomeDataResponse } from "./api";
import {
  articleJsonLd,
  breadcrumbJsonLd,
  clearAllJsonLd,
  collectionJsonLd,
  organizationJsonLd,
  pageJsonLd,
  setDocumentMeta,
  setJsonLd,
  websiteJsonLd,
} from "./seo";
import {
  PRIMARY_TAXONOMY,
  articleHref,
  categoryHref,
  findCategoryBySlugOrName,
  parentGroupForCategory,
  slugifyCategory,
  type CategoryDef,
} from "./taxonomy";
import { articleReadTime, formatDate, parseArticleSections, readTime, responsiveImageProps, slugToTitleFallback, withTag, type FaqItem } from "./utils";
import logoUrl from "./assets/logo.png";

const AdminPanel = lazy(() => import("./AdminPanel"));

type Product = ApiResponse<typeof api, "getArticle">["products"][number];
type Settings = ApiResponse<typeof api, "getSettings">["settings"];

type StaticPageKey =
  | "about"
  | "contact"
  | "affiliate-disclosure"
  | "privacy-policy"
  | "terms-and-conditions"
  | "disclaimer";

type RouteState =
  | { kind: "home" }
  | { kind: "blog"; page: number; category: string }
  | { kind: "article"; slug: string }
  | { kind: "category"; slug: string; page: number }
  | { kind: "search"; query: string }
  | { kind: "page"; page: StaticPageKey }
  | { kind: "admin"; mode: "login" | "dashboard" }
  | { kind: "not-found" };

const STATIC_PAGES: Record<
  Exclude<StaticPageKey, "contact">,
  {
    title: string;
    metaTitle: string;
    description: string;
    schemaType: "AboutPage" | "WebPage";
    intro: string;
    sections: { heading: string; body: string[] }[];
  }
> = {
  about: {
    title: "About Celebrations Stuff",
    metaTitle: "About Us",
    description:
      "Learn how Celebrations Stuff researches gift guides, kitchen upgrades, home essentials, and Amazon product recommendations.",
    schemaType: "AboutPage",
    intro:
      "Celebrations Stuff is an independent editorial product discovery and gift-guide publication helping readers choose practical, lasting items for everyday living and meaningful celebrations.",
    sections: [
      {
        heading: "Our Editorial Focus",
        body: [
          "We publish straightforward buying guides and curated shopping roundups across Home & Living, Gift Guides, Fashion, Beauty, Lifestyle, and Seasonal Finds.",
          "Rather than padding guides with filler, every article highlights clear buying criteria—materials, sizing, ease of maintenance, and who each option suits best—before linking directly to live Amazon listings.",
        ],
      },
      {
        heading: "How We Select Recommendations",
        body: [
          "Recommendations are selected based on practical utility, verified product specifications, feature-to-price value, and consistent customer feedback signals.",
          "Celebrations Stuff is reader-supported through the Amazon Services LLC Associates Program. When you follow a product link and make a qualifying purchase, we may earn a commission at no additional cost to you.",
        ],
      },
    ],
  },
  "affiliate-disclosure": {
    title: "Affiliate Disclosure",
    metaTitle: "Affiliate Disclosure",
    description:
      "Full disclosure of how Celebrations Stuff participates in the Amazon Services LLC Associates Program and displays advertisements.",
    schemaType: "WebPage",
    intro:
      "Transparency is central to our editorial work. This disclosure explains how Celebrations Stuff is funded and how affiliate links work across the site.",
    sections: [
      {
        heading: "Amazon Associates Program Participation",
        body: [
          "Celebrations Stuff is a participant in the Amazon Services LLC Associates Program, an affiliate advertising program designed to provide a means for sites to earn advertising fees by advertising and linking to Amazon.com.",
          "As an Amazon Associate, Celebrations Stuff earns from qualifying purchases. Product buttons labeled Buy Now include our affiliate tracking tag and take you to Amazon at the exact same price you would pay directly.",
        ],
      },
      {
        heading: "Editorial Independence & Pricing",
        body: [
          "Commission potential does not dictate editorial placement or buying advice. We link to current Amazon pages so readers can verify live prices, shipping options, and stock availability prior to checkout.",
          "Product prices and availability are accurate as of the date/time indicated on the Amazon listing and are subject to change without notice.",
        ],
      },
      {
        heading: "Display Advertising",
        body: [
          "Celebrations Stuff may also display advertising provided by Google AdSense or third-party ad networks. Advertisers do not influence our product roundups or editorial content.",
        ],
      },
    ],
  },
  "privacy-policy": {
    title: "Privacy Policy",
    metaTitle: "Privacy Policy",
    description:
      "How Celebrations Stuff handles anonymous usage metrics, contact form submissions, cookies, and third-party affiliate or ad links.",
    schemaType: "WebPage",
    intro:
      "This Privacy Policy describes what information Celebrations Stuff collects when you browse our articles or contact our editorial team.",
    sections: [
      {
        heading: "Information Collected",
        body: [
          "Browsing: Public readers do not need an account to read Celebrations Stuff. Standard server logs and basic aggregate page-view counts may be recorded to maintain site reliability and understand popular topics.",
          "Contact Form: When you submit a message via the Contact Us page, we store your name, email address, and message solely to read and respond to your inquiry.",
        ],
      },
      {
        heading: "Cookies, Advertising & Outbound Affiliate Links",
        body: [
          "Third-party advertising partners such as Google AdSense may use cookies to display relevant advertisements. You can manage personalized ad preferences through Google Ads Settings or your browser controls.",
          "Outbound product links redirect to Amazon.com. Once you navigate to Amazon, Amazon's own privacy notice and cookie practices apply.",
        ],
      },
      {
        heading: "Data Requests",
        body: [
          "You may request deletion of a prior contact message at any time by reaching out via our Contact page.",
        ],
      },
    ],
  },
  "terms-and-conditions": {
    title: "Terms & Conditions",
    metaTitle: "Terms & Conditions",
    description:
      "Terms governing the use of Celebrations Stuff editorial content, outbound Amazon links, and intellectual property.",
    schemaType: "WebPage",
    intro: "By accessing or reading Celebrations Stuff, you agree to the following terms and conditions.",
    sections: [
      {
        heading: "Informational Purpose",
        body: [
          "All articles, buying guides, and product comparisons on Celebrations Stuff are provided for general informational purposes. Product specifications, pricing, and availability on Amazon change frequently; the live Amazon listing controls at purchase.",
          "Content on this website does not constitute medical, legal, financial, or safety certification advice.",
        ],
      },
      {
        heading: "Affiliate Relationships",
        body: [
          "Outbound product links are affiliate links under the Amazon Associates Program. Qualifying purchases may earn a commission for Celebrations Stuff at no extra cost to you.",
        ],
      },
      {
        heading: "Intellectual Property",
        body: [
          "Original articles, site copy, and branding belong to Celebrations Stuff. Product trademarks, brand names, and third-party imagery remain the property of their respective owners.",
        ],
      },
    ],
  },
  disclaimer: {
    title: "Disclaimer",
    metaTitle: "Disclaimer",
    description: "Editorial, pricing, product safety, and affiliate disclaimers for Celebrations Stuff.",
    schemaType: "WebPage",
    intro:
      "Please review the following disclaimers regarding product pricing, availability, and informational content published on Celebrations Stuff.",
    sections: [
      {
        heading: "Pricing & Availability Accuracy",
        body: [
          "Any listed prices referenced in guides are illustrative snapshots only. Because Amazon prices, promotions, and inventory change continuously, always verify the current price, seller details, and return policy on Amazon before purchasing.",
        ],
      },
      {
        heading: "No Professional or Manufacturer Warranty",
        body: [
          "Celebrations Stuff does not manufacture, warehouse, ship, or warrant any products featured in our guides. Product warranties, customer support, and fulfillment are handled by Amazon or the respective brand/manufacturer.",
        ],
      },
      {
        heading: "Affiliate Compensation",
        body: [
          "Celebrations Stuff participates in the Amazon Services LLC Associates Program. See our Affiliate Disclosure for complete details.",
        ],
      },
    ],
  },
};

const BLOG_PAGE_SIZE = 12;
const CATEGORY_PAGE_SIZE = 20;

function parseLocation(): RouteState {
  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);

  if (path === "/") return { kind: "home" };
  if (path === "/blog/" || path === "/blog") {
    const rawPage = Number.parseInt(params.get("page") ?? "1", 10);
    return {
      kind: "blog",
      page: Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1,
      category: params.get("category")?.trim() || "all",
    };
  }
  if (path === "/search/" || path === "/search") {
    return { kind: "search", query: params.get("q") ?? "" };
  }
  if (path === "/admin/login" || path === "/admin/login/") {
    return { kind: "admin", mode: "login" };
  }
  if (path === "/admin/dashboard" || path === "/admin/dashboard/") {
    return { kind: "admin", mode: "dashboard" };
  }
  const articleMatch = path.match(/^\/blog\/([^/]+)\/?$/);
  if (articleMatch) {
    try {
      return { kind: "article", slug: decodeURIComponent(articleMatch[1]!) };
    } catch {
      return { kind: "article", slug: articleMatch[1]! };
    }
  }
  const categoryMatch = path.match(/^\/category\/([^/]+)\/?$/);
  if (categoryMatch) {
    const rawPage = Number.parseInt(params.get("page") ?? "1", 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    try {
      return { kind: "category", slug: decodeURIComponent(categoryMatch[1]!), page };
    } catch {
      return { kind: "category", slug: categoryMatch[1]!, page };
    }
  }
  const cleanStatic = path.replace(/^\/|\/$/g, "");
  if (
    cleanStatic === "about" ||
    cleanStatic === "contact" ||
    cleanStatic === "affiliate-disclosure" ||
    cleanStatic === "privacy-policy" ||
    cleanStatic === "terms-and-conditions" ||
    cleanStatic === "disclaimer"
  ) {
    return { kind: "page", page: cleanStatic };
  }
  return { kind: "not-found" };
}

function pageNumbers(current: number, total: number): (number | "ellipsis")[] {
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

function TextWithInternalLinks({
  text,
  articlesMap,
  onNavigate,
}: {
  text: string;
  articlesMap: Map<string, ArticleSummary>;
  onNavigate: (href: string) => void;
}) {
  const regex = /https?:\/\/(?:www\.)?celebrationsstuff\.com\/blog\/([a-z0-9-]+)\/?/gi;
  if (!regex.test(text)) {
    return <>{text}</>;
  }
  regex.lastIndex = 0;

  const parts: (string | { slug: string; target?: ArticleSummary })[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const slug = match[1]!.toLowerCase();
    parts.push({ slug, target: articlesMap.get(slug) });
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return (
    <>
      {parts.map((p, idx) => {
        if (typeof p === "string") return <Fragment key={idx}>{p}</Fragment>;
        const title = p.target ? p.target.title : slugToTitleFallback(p.slug);
        return (
          <AppLink
            key={idx}
            href={`/blog/${encodeURIComponent(p.slug)}/`}
            onNavigate={onNavigate}
            className="font-bold text-[var(--accent)] hover:underline"
          >
            {title}
          </AppLink>
        );
      })}
    </>
  );
}

function FaqAccordionItem({ item }: { item: FaqItem }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      className="faq-item group overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] transition hover:border-[var(--border-strong)]"
    >
      <summary
        aria-expanded={open}
        className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 font-display text-lg font-bold text-[var(--text)] select-none transition hover:text-[var(--accent)] sm:p-5"
      >
        <span className="leading-snug">{item.question}</span>
        <span
          className={`faq-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-base font-bold transition-all ${
            open
              ? "bg-[var(--accent-tint)] text-[var(--accent)]"
              : "bg-[var(--surface-alt)] text-[var(--text-muted)] group-hover:text-[var(--accent)]"
          }`}
          aria-hidden="true"
        >
          {open ? "−" : "+"}
        </span>
      </summary>
      <div className="border-t border-[var(--border)] px-4 py-4 text-base leading-relaxed text-[var(--text-muted)] sm:px-5">
        {item.answer.split(/\n\s*\n/).map((para, i) => (
          <p key={i} className="mb-2 last:mb-0">
            {para.trim()}
          </p>
        ))}
      </div>
    </details>
  );
}

function FaqAccordion({ items }: { items: FaqItem[] }) {
  if (!items || items.length === 0) return null;
  return (
    <div className="faq-accordion-group not-prose my-6 space-y-3">
      {items.map((item, idx) => (
        <FaqAccordionItem key={idx} item={item} />
      ))}
    </div>
  );
}

function RelatedGuidesGrid({
  slugs,
  articlesMap,
  onNavigate,
}: {
  slugs: string[];
  articlesMap: Map<string, ArticleSummary>;
  onNavigate: (href: string) => void;
}) {
  if (!slugs || slugs.length === 0) return null;
  return (
    <div className="not-prose my-6 grid gap-4 sm:grid-cols-2">
      {slugs.map((slug) => {
        const target = articlesMap.get(slug);
        const title = target ? target.title : slugToTitleFallback(slug);
        const category = target ? target.category : "Buying Guide";
        const href = articleHref(slug);
        return (
          <AppLink
            key={slug}
            href={href}
            onNavigate={onNavigate}
            className="group flex items-center gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-sm transition hover:border-[var(--border-strong)] hover:shadow-md"
          >
            {target ? (
              <div className="relative aspect-[16/10] w-24 shrink-0 overflow-hidden rounded bg-[var(--surface-alt)]">
                <CoverImage article={target} className="h-full w-full object-cover" width={200} height={125} />
              </div>
            ) : null}
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-soft)]">
                {category}
              </span>
              <h4 className="font-display text-base font-bold text-[var(--text)] group-hover:text-[var(--accent)] line-clamp-2">
                {title}
              </h4>
            </div>
          </AppLink>
        );
      })}
    </div>
  );
}

function ArticleContentWithInlineProducts({
  article,
  products,
  settings,
  allArticles = [],
  onNavigate,
}: {
  article: Article;
  products: Product[];
  settings: Settings;
  allArticles?: ArticleSummary[];
  onNavigate: (href: string) => void;
}) {
  const { sections, unassigned } = useMemo(
    () => parseArticleSections(article.content, article.title, products),
    [article.content, article.title, products],
  );

  const articlesMap = useMemo(() => new Map(allArticles.map((a) => [a.slug, a])), [allArticles]);
  const adInsertionIndex = Math.min(3, Math.max(1, Math.floor(sections.length / 2)));

  return (
    <div className="article-body mt-7 text-[17px]">
      {sections.map((sec, secIdx) => (
        <Fragment key={secIdx}>
          {sec.heading && <h2>{sec.heading.replace(/^##\s*/, "")}</h2>}

          {sec.isFaq && sec.faqItems && sec.faqItems.length > 0 ? (
            <FaqAccordion items={sec.faqItems} />
          ) : sec.isRelated && sec.relatedSlugs && sec.relatedSlugs.length > 0 ? (
            <RelatedGuidesGrid slugs={sec.relatedSlugs} articlesMap={articlesMap} onNavigate={onNavigate} />
          ) : (
            sec.blocks.map((block, bIdx) => {
              if (block.startsWith("### ")) {
                return <h3 key={bIdx}>{block.slice(4)}</h3>;
              }
              const lines = block
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean);
              if (lines.length > 0 && lines.every((l) => l.startsWith("- "))) {
                return (
                  <ul key={bIdx}>
                    {lines.map((l, j) => (
                      <li key={j}>
                        <TextWithInternalLinks text={l.slice(2)} articlesMap={articlesMap} onNavigate={onNavigate} />
                      </li>
                    ))}
                  </ul>
                );
              }
              if (/^Price:\s*/i.test(block)) {
                return (
                  <p key={bIdx} className="text-sm font-medium text-[var(--text-muted)]">
                    {block}
                  </p>
                );
              }
              return (
                <p key={bIdx}>
                  <TextWithInternalLinks text={block} articlesMap={articlesMap} onNavigate={onNavigate} />
                </p>
              );
            })
          )}

          {sec.product && (
            <InlineProductCard
              product={sec.product}
              tag={settings.amazonTag}
              rank={sec.rank}
              eager={sec.rank ? sec.rank <= 2 : false}
            />
          )}

          {secIdx === adInsertionIndex && settings.adsEnabled && settings.inArticleAdCode && (
            <div className="not-prose my-8">
              <AdSlot
                code={settings.inArticleAdCode}
                enabled={settings.adsEnabled}
                label="In-article advertisement"
              />
            </div>
          )}
        </Fragment>
      ))}

      {unassigned.length > 0 && (
        <section aria-labelledby="additional-picks-heading" className="not-prose mt-10">
          <h2
            id="additional-picks-heading"
            className="font-display border-b border-[var(--border-strong)] pb-3 text-2xl sm:text-3xl"
          >
            More Recommended Picks ({unassigned.length})
          </h2>
          <div className="mt-6 flex flex-col gap-6">
            {unassigned.map((p, i) => (
              <InlineProductCard
                key={p.id}
                product={p}
                tag={settings.amazonTag}
                rank={products.length - unassigned.length + i + 1}
              />
            ))}
          </div>
        </section>
      )}

      <p className="mt-8 text-xs leading-relaxed text-[var(--text-muted)]">
        {settings.disclosure}{" "}
        <AppLink href="/disclaimer/" onNavigate={onNavigate} className="underline underline-offset-2">
          Pricing &amp; product disclaimer
        </AppLink>
      </p>
    </div>
  );
}

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ---------------- navigation & shared UI ---------------- */

function AppLink({
  href,
  onNavigate,
  onClick,
  children,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  onNavigate: (href: string) => void;
}) {
  return (
    <a
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (
          !e.defaultPrevented &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.shiftKey &&
          !e.altKey &&
          e.button === 0 &&
          (!rest.target || rest.target === "_self")
        ) {
          e.preventDefault();
          onNavigate(href);
        }
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

function AdSlot({ code, enabled, label }: { code: string; enabled: boolean; label: string }) {
  if (!enabled || !code.trim()) return null;
  return (
    <div
      className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]"
      aria-label={label}
      dangerouslySetInnerHTML={{ __html: code }}
    />
  );
}

function AffiliateButton({
  url,
  tag,
  label = "Buy Now",
  className = "",
}: {
  url: string;
  tag: string;
  label?: string;
  className?: string;
}) {
  const href = withTag(url, tag);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="sponsored noopener noreferrer"
      className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[var(--accent-dark)] ${className}`}
    >
      {label} <span aria-hidden="true">→</span>
    </a>
  );
}

function CoverImage({
  article,
  className,
  eager,
  width = 1200,
  height = 750,
  sizes = "(max-width: 768px) 100vw, 400px",
}: {
  article: ArticleSummary;
  className?: string;
  eager?: boolean;
  width?: number;
  height?: number;
  sizes?: string;
}) {
  const [broken, setBroken] = useState(false);
  if (!article.coverImageUrl || broken) {
    return (
      <div
        className={`flex items-center justify-center overflow-hidden bg-[var(--surface-alt)] ${className ?? ""}`}
        aria-hidden="true"
      >
        <span className="font-display line-clamp-2 px-4 text-center text-lg text-[var(--text-muted)]">
          {article.category}
        </span>
      </div>
    );
  }
  const imgProps = responsiveImageProps(article.coverImageUrl, sizes);
  return (
    <img
      {...imgProps}
      alt={article.title}
      width={width}
      height={height}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={eager ? "high" : undefined}
      onError={() => setBroken(true)}
      className={`object-cover ${className ?? ""}`}
    />
  );
}

function ProductImage({
  product,
  className,
  eager = false,
}: {
  product: Pick<Product, "imageUrl" | "title">;
  className?: string;
  eager?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  if (!product.imageUrl || broken) {
    return (
      <div
        className={`flex w-full items-center justify-center bg-[var(--surface-alt)] text-sm font-medium text-[var(--text-muted)] ${className ? className : "aspect-[4/3]"}`}
        aria-hidden="true"
      >
        Product Photo
      </div>
    );
  }
  const imgProps = responsiveImageProps(product.imageUrl, "(max-width: 640px) 90vw, 360px");
  return (
    <img
      {...imgProps}
      alt={product.title}
      width={400}
      height={300}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={() => setBroken(true)}
      className={`object-contain object-center ${className ?? ""}`}
    />
  );
}

function InlineProductCard({
  product,
  tag,
  rank,
  eager = false,
}: {
  product: Product;
  tag: string;
  rank?: number;
  eager?: boolean;
}) {
  return (
    <aside
      aria-label={`Product details: ${product.title}`}
      className="not-prose my-7 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] transition hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-elevated)]"
    >
      <div className="flex flex-col sm:flex-row">
        {/* Consistent 4:3 image container with object-fit: contain on a clean light background */}
        <div className="relative flex aspect-[4/3] w-full items-center justify-center bg-white p-3 sm:w-2/5 sm:shrink-0 sm:border-r sm:border-[var(--border)]">
          <ProductImage
            product={product}
            eager={eager}
            className="h-full w-full object-contain"
          />
          {(typeof rank === "number" || product.badge) && (
            <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
              {typeof rank === "number" && (
                <span className="rounded-full bg-[var(--surface)]/95 px-2.5 py-1 text-[11px] font-bold text-[var(--text)] shadow-sm ring-1 ring-[var(--border)]">
                  #{rank}
                </span>
              )}
              {product.badge && (
                <span className="rounded-full bg-[var(--gold-bg)] px-2.5 py-1 text-[11px] font-bold text-[var(--gold-text)] shadow-sm ring-1 ring-amber-200">
                  {product.badge}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Product details and prominent Buy Now button */}
        <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
          <div>
            <h3 className="font-display text-lg font-bold leading-snug text-[var(--text)] sm:text-xl">
              {product.title}
            </h3>
            {product.shortNote && (
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">{product.shortNote}</p>
            )}
          </div>

          <div className="mt-5 border-t border-[var(--border)] pt-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                {product.price ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    Listed price: <strong className="text-base font-bold text-[var(--text)]">{product.price}</strong>{" "}
                    <span className="text-[11px]">(subject to change)</span>
                  </p>
                ) : (
                  <p className="text-xs font-medium text-[var(--text-muted)]">Check live price on Amazon</p>
                )}
              </div>
              <div>
                <AffiliateButton
                  url={product.amazonUrl}
                  tag={tag}
                  label="Buy Now"
                  className="w-full sm:w-auto"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

function ArticleCard({ article, onNavigate }: { article: ArticleSummary; onNavigate: (href: string) => void }) {
  const href = articleHref(article.slug);
  const catLink = categoryHref(article.category);
  return (
    <article className="group flex flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] transition hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-elevated)]">
      <AppLink
        href={href}
        onNavigate={onNavigate}
        aria-label={article.title}
        className="block overflow-hidden bg-[var(--surface-alt)]"
      >
        <CoverImage
          article={article}
          className="aspect-[16/10] w-full transition duration-300 group-hover:scale-[1.02]"
          width={800}
          height={500}
        />
      </AppLink>
      <div className="flex flex-1 flex-col p-5">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em]">
          <AppLink
            href={catLink}
            onNavigate={onNavigate}
            className="text-[var(--accent-soft)] hover:underline"
          >
            {article.category}
          </AppLink>
          <span className="text-[var(--text-muted)]" aria-hidden="true">
            ·
          </span>
          <time dateTime={article.createdAt} className="text-[var(--text-muted)]">
            {formatDate(article.createdAt)}
          </time>
        </div>
        <h3 className="mt-2 font-display text-xl leading-snug text-[var(--text)]">
          <AppLink href={href} onNavigate={onNavigate} className="hover:text-[var(--accent)]">
            {article.title}
          </AppLink>
        </h3>
        {article.excerpt && (
          <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-[var(--text-muted)]">{article.excerpt}</p>
        )}
        <div className="mt-auto flex items-center justify-between gap-3 pt-4 text-xs text-[var(--text-muted)]">
          <span>
            {articleReadTime(article)} min read
            {article.productCount > 0
              ? ` · ${article.productCount} pick${article.productCount === 1 ? "" : "s"}`
              : ""}
          </span>
          <AppLink
            href={href}
            onNavigate={onNavigate}
            className="font-bold text-[var(--accent-soft)] hover:underline"
          >
            Read guide →
          </AppLink>
        </div>
      </div>
    </article>
  );
}

function SidebarArticleRow({ article, onNavigate }: { article: ArticleSummary; onNavigate: (href: string) => void }) {
  const href = articleHref(article.slug);
  return (
    <AppLink href={href} onNavigate={onNavigate} className="group flex items-start gap-3 py-3">
      <CoverImage
        article={article}
        className="h-14 w-14 shrink-0 rounded-lg border border-[var(--border)]"
        width={112}
        height={112}
        sizes="56px"
      />
      <span className="min-w-0">
        <span className="block truncate text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--accent-soft)]">
          {article.category}
        </span>
        <span className="mt-0.5 block font-display text-[15px] leading-snug text-[var(--text)] group-hover:text-[var(--accent)]">
          {article.title}
        </span>
        <span className="mt-0.5 block text-xs text-[var(--text-muted)]">{formatDate(article.createdAt)}</span>
      </span>
    </AppLink>
  );
}

function Pagination({
  page,
  totalPages,
  onChange,
  buildHref,
  onNavigate,
  label,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  buildHref?: (page: number) => string;
  onNavigate?: (href: string) => void;
  label: string;
}) {
  if (totalPages <= 1) return null;
  const btnCls =
    "inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-semibold text-[var(--text)] transition hover:border-[var(--accent)] disabled:opacity-40";
  const renderControl = (targetPage: number, content: string, isCurrent = false, rel?: string) => {
    const cls = isCurrent
      ? "inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-full bg-[var(--accent)] px-3.5 py-2 text-sm font-bold text-white"
      : btnCls;
    if (buildHref && onNavigate) {
      return (
        <AppLink
          key={`p-${targetPage}-${content}`}
          href={buildHref(targetPage)}
          rel={rel}
          onNavigate={onNavigate}
          aria-current={isCurrent ? "page" : undefined}
          aria-label={`Page ${targetPage}`}
          className={cls}
        >
          {content}
        </AppLink>
      );
    }
    return (
      <button
        key={`p-${targetPage}-${content}`}
        type="button"
        onClick={() => onChange(targetPage)}
        aria-current={isCurrent ? "page" : undefined}
        aria-label={`Page ${targetPage}`}
        className={cls}
      >
        {content}
      </button>
    );
  };
  return (
    <nav className="mt-8 flex flex-wrap items-center justify-center gap-2" aria-label={label}>
      {page > 1 ? (
        renderControl(page - 1, "← Prev", false, "prev")
      ) : (
        <button type="button" disabled className={btnCls}>
          ← Prev
        </button>
      )}
      {pageNumbers(page, totalPages).map((p, i) =>
        p === "ellipsis" ? (
          <span key={`e-${i}`} className="px-1 text-[var(--text-muted)]" aria-hidden="true">
            …
          </span>
        ) : (
          renderControl(p, String(p), p === page)
        ),
      )}
      {page < totalPages ? (
        renderControl(page + 1, "Next →", false, "next")
      ) : (
        <button type="button" disabled className={btnCls}>
          Next →
        </button>
      )}
      <span className="w-full text-center text-xs text-[var(--text-muted)] sm:w-auto sm:text-left">
        Page {page} of {totalPages}
      </span>
    </nav>
  );
}

function Breadcrumbs({
  items,
  onNavigate,
}: {
  items: { label: string; href?: string }[];
  onNavigate: (href: string) => void;
}) {
  return (
    <nav aria-label="Breadcrumb" className="text-xs font-medium text-[var(--text-muted)]">
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((item, idx) => (
          <li key={`${item.label}-${idx}`} className="flex items-center gap-1.5">
            {idx > 0 && <span aria-hidden="true">/</span>}
            {item.href ? (
              <AppLink href={item.href} onNavigate={onNavigate} className="hover:text-[var(--accent)] hover:underline">
                {item.label}
              </AppLink>
            ) : (
              <span aria-current="page" className="font-semibold text-[var(--text)]">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/* ---------------- header & footer (public — ZERO admin links) ---------------- */

function SiteHeader({
  settings,
  currentPath,
  activeCategoryNames,
  onNavigate,
}: {
  settings: Settings;
  currentPath: string;
  activeCategoryNames: Set<string>;
  onNavigate: (href: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [mobileExpanded, setMobileExpanded] = useState<string | null>(null);

  useEffect(() => {
    setMenuOpen(false);
    setOpenDropdown(null);
  }, [currentPath]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setOpenDropdown(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const navLinkCls = (href: string) => {
    const active = href === "/" ? currentPath === "/" : currentPath.startsWith(href);
    return `whitespace-nowrap rounded-full px-3 py-2 text-sm font-semibold transition ${
      active
        ? "bg-[var(--accent-tint)] text-[var(--accent-soft)]"
        : "text-[var(--text-muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
    }`;
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/95 pt-safe backdrop-blur">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-[var(--accent)] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white"
      >
        Skip to main content
      </a>

      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <AppLink href="/" onNavigate={onNavigate} className="flex min-w-0 items-center gap-3">
          <img
            src={logoUrl}
            alt=""
            width={40}
            height={40}
            className="h-10 w-10 shrink-0 rounded-full border border-[var(--border)] object-cover"
          />
          <span className="min-w-0">
            <span className="font-display block truncate text-[22px] leading-none text-[var(--text)]">
              {settings.siteName}
            </span>
            <span className="mt-0.5 block text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--accent-soft)]">
              Editorial Shopping &amp; Gift Guides
            </span>
          </span>
        </AppLink>

        {/* Desktop primary navigation */}
        <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Primary navigation">
          <AppLink href="/" onNavigate={onNavigate} className={navLinkCls("/")}>
            Home
          </AppLink>
          {PRIMARY_TAXONOMY.map((group) => {
            const activeSubs = group.subcategories.filter((s) => activeCategoryNames.has(s.name.toLowerCase()));
            const groupHref = `/category/${group.slug}/`;
            if (activeSubs.length === 0) {
              return (
                <AppLink key={group.slug} href={groupHref} onNavigate={onNavigate} className={navLinkCls(groupHref)}>
                  {group.name}
                </AppLink>
              );
            }
            const isOpen = openDropdown === group.slug;
            return (
              <div
                key={group.slug}
                className="relative"
                onMouseEnter={() => setOpenDropdown(group.slug)}
                onMouseLeave={() => setOpenDropdown((cur) => (cur === group.slug ? null : cur))}
              >
                <div className="flex items-center">
                  <AppLink href={groupHref} onNavigate={onNavigate} className={navLinkCls(groupHref)}>
                    {group.name}
                  </AppLink>
                  <button
                    type="button"
                    aria-label={`${group.name} subcategories`}
                    aria-expanded={isOpen}
                    onClick={() => setOpenDropdown(isOpen ? null : group.slug)}
                    className="-ml-1.5 inline-flex min-h-[36px] min-w-[28px] items-center justify-center rounded-full text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    <span aria-hidden="true">▾</span>
                  </button>
                </div>
                {isOpen && (
                  <div className="absolute left-0 top-full z-40 w-60 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] py-2 shadow-[var(--shadow-elevated)]">
                    <AppLink
                      href={groupHref}
                      onNavigate={onNavigate}
                      className="block px-4 py-2 text-sm font-bold text-[var(--accent-soft)] hover:bg-[var(--surface-alt)]"
                    >
                      All {group.name}
                    </AppLink>
                    <div className="my-1 border-t border-[var(--border)]" />
                    {activeSubs.map((sub) => (
                      <AppLink
                        key={sub.slug}
                        href={`/category/${sub.slug}/`}
                        onNavigate={onNavigate}
                        className="block px-4 py-2 text-sm text-[var(--text-muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
                      >
                        {sub.name}
                      </AppLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <AppLink href="/blog/" onNavigate={onNavigate} className={navLinkCls("/blog/")}>
            Blog
          </AppLink>
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <AppLink
            href="/search/"
            onNavigate={onNavigate}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3.5 py-1.5 text-sm font-semibold text-[var(--text)] hover:border-[var(--border-strong)]"
            aria-label="Search guides"
          >
            Search
          </AppLink>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--text)] lg:hidden"
          >
            {menuOpen ? "Close" : "Menu"}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {menuOpen && (
        <nav
          id="mobile-nav"
          className="max-h-[75vh] overflow-y-auto border-t border-[var(--border)] bg-[var(--surface)] px-4 py-4 lg:hidden"
          aria-label="Mobile navigation"
        >
          <div className="flex flex-col divide-y divide-[var(--border)]">
            <AppLink href="/" onNavigate={onNavigate} className="py-3 text-base font-semibold text-[var(--text)]">
              Home
            </AppLink>
            {PRIMARY_TAXONOMY.map((group) => {
              const activeSubs = group.subcategories.filter((s) => activeCategoryNames.has(s.name.toLowerCase()));
              const groupHref = `/category/${group.slug}/`;
              if (activeSubs.length === 0) {
                return (
                  <AppLink
                    key={group.slug}
                    href={groupHref}
                    onNavigate={onNavigate}
                    className="py-3 text-base font-semibold text-[var(--text)]"
                  >
                    {group.name}
                  </AppLink>
                );
              }
              const expanded = mobileExpanded === group.slug;
              return (
                <div key={group.slug} className="py-1">
                  <div className="flex items-center justify-between">
                    <AppLink
                      href={groupHref}
                      onNavigate={onNavigate}
                      className="flex-1 py-2.5 text-base font-semibold text-[var(--text)]"
                    >
                      {group.name}
                    </AppLink>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-label={`Toggle ${group.name} topics`}
                      onClick={() => setMobileExpanded(expanded ? null : group.slug)}
                      className="min-w-[44px] py-2 text-center text-sm text-[var(--text-muted)]"
                    >
                      {expanded ? "▴" : "▾"}
                    </button>
                  </div>
                  {expanded && (
                    <div className="flex flex-col gap-1 pb-2 pl-3">
                      {activeSubs.map((sub) => (
                        <AppLink
                          key={sub.slug}
                          href={`/category/${sub.slug}/`}
                          onNavigate={onNavigate}
                          className="py-2 text-sm text-[var(--text-muted)]"
                        >
                          {sub.name}
                        </AppLink>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            <AppLink href="/blog/" onNavigate={onNavigate} className="py-3 text-base font-semibold text-[var(--text)]">
              Blog
            </AppLink>
            <AppLink href="/search/" onNavigate={onNavigate} className="py-3 text-base font-semibold text-[var(--text)]">
              Search
            </AppLink>
          </div>
        </nav>
      )}
    </header>
  );
}

function SiteFooter({
  settings,
  onNavigate,
}: {
  settings: Settings;
  onNavigate: (href: string) => void;
}) {
  const companyLinks = [
    { label: "About Us", href: "/about/" },
    { label: "Contact Us", href: "/contact/" },
    { label: "Affiliate Disclosure", href: "/affiliate-disclosure/" },
    { label: "Privacy Policy", href: "/privacy-policy/" },
    { label: "Terms & Conditions", href: "/terms-and-conditions/" },
    { label: "Disclaimer", href: "/disclaimer/" },
  ];

  return (
    <footer className="border-t border-[var(--border)] bg-[var(--footer-bg)] text-[var(--text)]">
      <div className="mx-auto max-w-6xl px-4 py-12">
        <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <AppLink href="/" onNavigate={onNavigate} className="inline-flex items-center gap-3">
              <img
                src={logoUrl}
                alt=""
                width={44}
                height={44}
                loading="lazy"
                className="h-11 w-11 rounded-full border border-[var(--border-strong)] object-cover"
              />
              <span className="font-display text-2xl leading-none">{settings.siteName}</span>
            </AppLink>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-[var(--text-muted)]">{settings.tagline}</p>
            <p className="mt-3 max-w-sm text-xs leading-relaxed text-[var(--text-muted)]">
              Every buying guide focuses on practical features and links directly to Amazon so you can verify current pricing and availability before purchasing.
            </p>
          </div>

          <nav aria-label="Footer categories">
            <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--accent-soft)]">Categories</h2>
            <ul className="mt-4 flex flex-col gap-2.5 text-sm">
              {PRIMARY_TAXONOMY.map((g) => (
                <li key={g.slug}>
                  <AppLink
                    href={`/category/${g.slug}/`}
                    onNavigate={onNavigate}
                    className="text-[var(--text-muted)] transition hover:text-[var(--accent)]"
                  >
                    {g.name}
                  </AppLink>
                </li>
              ))}
              <li>
                <AppLink href="/blog/" onNavigate={onNavigate} className="font-semibold text-[var(--text)] hover:text-[var(--accent)]">
                  All Buying Guides
                </AppLink>
              </li>
            </ul>
          </nav>

          <nav aria-label="Company and policies">
            <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--accent-soft)]">Company &amp; Legal</h2>
            <ul className="mt-4 flex flex-col gap-2.5 text-sm">
              {companyLinks.map((l) => (
                <li key={l.href}>
                  <AppLink
                    href={l.href}
                    onNavigate={onNavigate}
                    className="text-[var(--text-muted)] transition hover:text-[var(--accent)]"
                  >
                    {l.label}
                  </AppLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="mt-10 border-t border-[var(--border-strong)] pt-6 text-xs leading-relaxed text-[var(--text-muted)]">
          <p>{settings.disclosure}</p>
          <p className="mt-3">
            © {new Date().getFullYear()} {settings.siteName}. All rights reserved.{" "}
            <AppLink href="/affiliate-disclosure/" onNavigate={onNavigate} className="font-semibold text-[var(--text)] underline underline-offset-2">
              Read full affiliate disclosure
            </AppLink>
          </p>
        </div>
      </div>
    </footer>
  );
}

/* ---------------- public views ---------------- */

function useResponsivePageSize(): number {
  const [pageSize, setPageSize] = useState<number>(() => {
    if (typeof window === "undefined") return 3;
    const w = window.innerWidth;
    if (w >= 1024) return 3;
    if (w >= 640) return 2;
    return 1;
  });

  useEffect(() => {
    function onResize() {
      const w = window.innerWidth;
      let next = 1;
      if (w >= 1024) next = 3;
      else if (w >= 640) next = 2;
      setPageSize((prev) => (prev !== next ? next : prev));
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return pageSize;
}

function TrendingProductCard({
  product,
  tag,
  onNavigate,
}: {
  product: FeaturedProduct;
  tag: string;
  onNavigate: (href: string) => void;
}) {
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] transition hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-elevated)]">
      <div className="relative flex h-[220px] w-full shrink-0 items-center justify-center border-b border-[var(--border)] bg-white p-3.5 sm:h-[240px] sm:p-4 lg:h-[280px]">
        <ProductImage product={product} className="h-full w-full object-contain object-center" />
        {product.badge && (
          <span className="absolute left-3 top-3 rounded-full bg-[var(--gold-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--gold-text)] ring-1 ring-amber-200 shadow-sm">
            {product.badge}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <AppLink
          href={articleHref(product.articleSlug)}
          onNavigate={onNavigate}
          className="line-clamp-1 text-xs font-bold uppercase tracking-[0.08em] text-[var(--accent-soft)] hover:underline"
        >
          From: {product.articleTitle}
        </AppLink>
        <h3 className="mt-1.5 line-clamp-3 font-display text-base font-bold leading-snug text-[var(--text)] sm:text-lg">
          {product.title}
        </h3>
        {product.shortNote && (
          <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-[var(--text-muted)]">
            {product.shortNote}
          </p>
        )}
        <div className="mt-auto pt-4">
          {product.price && (
            <p className="mb-2 text-xs font-medium text-[var(--text-muted)]">
              Listed: <strong className="font-bold text-[var(--text)]">{product.price}</strong>
            </p>
          )}
          <AffiliateButton
            url={product.amazonUrl}
            tag={tag}
            label="Buy Now"
            className="w-full min-h-[42px] py-2 text-sm font-bold shadow-sm"
          />
        </div>
      </div>
    </article>
  );
}

function usePrefersReducedMotion(): boolean {
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  return reducedMotion;
}

function TrendingProductsCarousel({
  initialProducts,
  totalProducts,
  tag,
  onNavigate,
}: {
  initialProducts: FeaturedProduct[];
  totalProducts?: number;
  tag: string;
  onNavigate: (href: string) => void;
}) {
  const pageSize = useResponsivePageSize();
  const reducedMotion = usePrefersReducedMotion();

  const effectiveTotal = Math.max(initialProducts.length, totalProducts ?? initialProducts.length);
  const [totalCount, setTotalCount] = useState(effectiveTotal);
  const [itemsByIndex, setItemsByIndex] = useState<Array<FeaturedProduct | undefined>>(() => {
    const arr = new Array<FeaturedProduct | undefined>(effectiveTotal);
    const seen = new Set<string>();
    for (let i = 0; i < initialProducts.length; i++) {
      const p = initialProducts[i]!;
      const k = p.asin || String(p.id);
      if (!seen.has(k)) {
        seen.add(k);
        arr[i] = p;
      }
    }
    return arr;
  });

  // Sync if initialProducts prop changes (e.g. route reload / query invalidation)
  useEffect(() => {
    const nextTotal = Math.max(initialProducts.length, totalProducts ?? initialProducts.length);
    setTotalCount(nextTotal);
    setItemsByIndex((prev) => {
      const next = new Array<FeaturedProduct | undefined>(nextTotal);
      for (let i = 0; i < Math.min(prev.length, nextTotal); i++) {
        next[i] = prev[i];
      }
      const seen = new Set<string>();
      for (const p of next) {
        if (p) seen.add(p.asin || String(p.id));
      }
      for (let i = 0; i < initialProducts.length; i++) {
        const p = initialProducts[i]!;
        const k = p.asin || String(p.id);
        if (!next[i] && !seen.has(k)) {
          seen.add(k);
          next[i] = p;
        }
      }
      return next;
    });
  }, [initialProducts, totalProducts]);

  const itemsRef = useRef(itemsByIndex);
  itemsRef.current = itemsByIndex;

  const [loadingSlide, setLoadingSlide] = useState<number | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  // Track index:
  // When totalPages > 1:
  // Index 0: Clone of Last Slide (S_{totalPages - 1})
  // Index 1..totalPages: Real Slides (S_0 .. S_{totalPages - 1})
  // Index totalPages + 1: Clone of First Slide (S_0)
  // Starts at Index 1 (first real slide)
  const [trackIndex, setTrackIndex] = useState(1);
  const [withTransition, setWithTransition] = useState(true);
  const isAnimatingRef = useRef(false);

  // Pause states
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isTabActive, setIsTabActive] = useState(() => {
    if (typeof document === "undefined") return true;
    return document.visibilityState === "visible";
  });

  // Action counter to restart the 5-second countdown on manual interaction
  const [resetKey, setResetKey] = useState(0);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Tab visibility listener
  useEffect(() => {
    const onVisibilityChange = () => {
      setIsTabActive(document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  // When pageSize changes (viewport breakpoint change), reset position cleanly
  useEffect(() => {
    setWithTransition(false);
    setTrackIndex(1);
    isAnimatingRef.current = false;
  }, [pageSize]);

  // Derive current display page (0-indexed for "Page X of Y")
  const displayPage = useMemo(() => {
    if (totalPages <= 0) return 0;
    if (trackIndex === 0) return totalPages - 1;
    if (trackIndex === totalPages + 1) return 0;
    return Math.max(0, Math.min(totalPages - 1, trackIndex - 1));
  }, [trackIndex, totalPages]);

  const ensureSlideLoaded = useCallback(
    (slideIdx: number) => {
      const start = slideIdx * pageSize;
      const end = Math.min(totalCount, start + pageSize);
      let missing = false;
      for (let i = start; i < end; i++) {
        if (!itemsRef.current[i]) {
          missing = true;
          break;
        }
      }
      if (!missing) {
        setBatchError(null);
        return;
      }

      const batchLimit = 12;
      const batchOffset = Math.floor(start / batchLimit) * batchLimit;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      setLoadingSlide(slideIdx);
      setBatchError(null);

      api
        .getFeaturedProducts({ offset: batchOffset, limit: batchLimit }, { signal: controller.signal })
        .then((res) => {
          if (requestSeqRef.current !== seq) return;
          const serverTotal = typeof res.total === "number" ? res.total : totalCount;
          if (serverTotal !== totalCount) setTotalCount(serverTotal);

          setItemsByIndex((prev) => {
            const next = new Array<FeaturedProduct | undefined>(Math.max(prev.length, serverTotal));
            for (let i = 0; i < prev.length; i++) next[i] = prev[i];
            const seen = new Set<string>();
            for (let i = 0; i < next.length; i++) {
              const existing = next[i];
              if (existing && (i < batchOffset || i >= batchOffset + res.products.length)) {
                seen.add(existing.asin || String(existing.id));
              }
            }
            for (let i = 0; i < res.products.length; i++) {
              const item = res.products[i]!;
              const k = item.asin || String(item.id);
              if (!seen.has(k)) {
                seen.add(k);
                next[batchOffset + i] = item;
              }
            }
            return next;
          });
          setLoadingSlide(null);
        })
        .catch((err) => {
          if (controller.signal.aborted || requestSeqRef.current !== seq) return;
          setLoadingSlide(null);
          setBatchError(err instanceof Error ? err.message : "Could not load products");
        });
    },
    [pageSize, totalCount],
  );

  // Ensure current displayPage is loaded when navigating/wrapping
  useEffect(() => {
    ensureSlideLoaded(displayPage);
  }, [displayPage, ensureSlideLoaded]);

  // Advance to next slide
  const handleNext = useCallback(() => {
    if (totalPages <= 1) return;
    if (isAnimatingRef.current) return;

    const nextDisplay = (displayPage + 1) % totalPages;
    ensureSlideLoaded(nextDisplay);

    if (reducedMotion) {
      setWithTransition(false);
      setTrackIndex((prev) => (prev >= totalPages ? 1 : prev + 1));
      setResetKey((k) => k + 1);
      return;
    }

    isAnimatingRef.current = true;
    setWithTransition(true);
    setTrackIndex((prev) => prev + 1);
    setResetKey((k) => k + 1);
  }, [totalPages, reducedMotion, displayPage, ensureSlideLoaded]);

  // Move to previous slide
  const handlePrev = useCallback(() => {
    if (totalPages <= 1) return;
    if (isAnimatingRef.current) return;

    const prevDisplay = (displayPage - 1 + totalPages) % totalPages;
    ensureSlideLoaded(prevDisplay);

    if (reducedMotion) {
      setWithTransition(false);
      setTrackIndex((prev) => (prev <= 1 ? totalPages : prev - 1));
      setResetKey((k) => k + 1);
      return;
    }

    isAnimatingRef.current = true;
    setWithTransition(true);
    setTrackIndex((prev) => prev - 1);
    setResetKey((k) => k + 1);
  }, [totalPages, reducedMotion, displayPage, ensureSlideLoaded]);

  // Handle transition end for seamless infinite looping
  const handleTransitionEnd = useCallback(
    (e: React.TransitionEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) return;

      if (trackIndex === totalPages + 1) {
        setWithTransition(false);
        setTrackIndex(1);
      } else if (trackIndex === 0) {
        setWithTransition(false);
        setTrackIndex(totalPages);
      } else {
        isAnimatingRef.current = false;
      }
    },
    [trackIndex, totalPages],
  );

  // If transition was disabled for a snap, re-enable it on next render frame
  useEffect(() => {
    if (!withTransition && !reducedMotion) {
      const id = requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setWithTransition(true);
          isAnimatingRef.current = false;
        });
      });
      return () => cancelAnimationFrame(id);
    }
  }, [withTransition, reducedMotion]);

  // 5-second automatic sliding timer
  useEffect(() => {
    if (isHovered || isFocused || !isTabActive || totalPages <= 1) {
      return;
    }

    const timer = setInterval(() => {
      handleNext();
    }, 5000);

    return () => clearInterval(timer);
  }, [isHovered, isFocused, isTabActive, totalPages, resetKey, handleNext]);

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      handlePrev();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      handleNext();
    }
  };

  // Build lightweight slide metadata slots; render full cards only for nearby slides to keep DOM lean
  const slideIndices = useMemo(() => {
    if (totalPages === 0) return [];
    if (totalPages === 1) return [{ idx: 0, key: "slide-0", isClone: false }];
    return [
      { idx: totalPages - 1, key: "clone-last", isClone: true },
      ...Array.from({ length: totalPages }, (_, idx) => ({ idx, key: `slide-${idx}`, isClone: false })),
      { idx: 0, key: "clone-first", isClone: true },
    ];
  }, [totalPages]);

  const shouldRenderSlideContent = (slideIdx: number) => {
    if (totalPages <= 3) return true;
    const dist = Math.abs(slideIdx - displayPage);
    return dist <= 1 || slideIdx === 0 || slideIdx === totalPages - 1;
  };

  return (
    <section
      className="mt-14 outline-none"
      aria-labelledby="finds-heading"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setIsFocused(false);
        }
      }}
      role="region"
      aria-roledescription="carousel"
      aria-label="Trending Amazon Finds slider"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[var(--border)] pb-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 id="finds-heading" className="font-display text-2xl sm:text-3xl">
            Trending Amazon Finds
          </h2>
          <AppLink
            href="/affiliate-disclosure/"
            onNavigate={onNavigate}
            className="text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--accent)] hover:underline"
          >
            Affiliate disclosure
          </AppLink>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center gap-2" role="group" aria-label="Trending products pagination">
            <span className="mr-1 text-xs font-semibold text-[var(--text-muted)]" aria-live="polite">
              Page {displayPage + 1} of {totalPages}
            </span>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Previous trending products"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-base font-bold text-[var(--text)] shadow-sm transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-alt)]"
            >
              ←
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Next trending products"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-base font-bold text-[var(--text)] shadow-sm transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-alt)]"
            >
              →
            </button>
          </div>
        )}
      </div>

      <div className="mt-7 overflow-hidden">
        <div
          className="flex"
          style={{
            transform: totalPages <= 1 ? "translateX(0%)" : `translateX(-${trackIndex * 100}%)`,
            transition: withTransition && !reducedMotion ? "transform 500ms ease-in-out" : "none",
          }}
          onTransitionEnd={handleTransitionEnd}
        >
          {slideIndices.map((slot) => {
            const start = slot.idx * pageSize;
            const end = Math.min(totalCount, start + pageSize);
            const slice = itemsByIndex.slice(start, end).filter((x): x is FeaturedProduct => Boolean(x));
            const renderFull = shouldRenderSlideContent(slot.idx);

            return (
              <div key={slot.key} className="w-full shrink-0 flex-none">
                {!renderFull ? (
                  <div className="min-h-[420px]" aria-hidden="true" />
                ) : slice.length > 0 ? (
                  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {slice.map((p) => (
                      <TrendingProductCard
                        key={slot.isClone ? `${slot.key}-${p.id}` : p.id}
                        product={p}
                        tag={tag}
                        onNavigate={onNavigate}
                      />
                    ))}
                  </div>
                ) : batchError && loadingSlide !== slot.idx ? (
                  <div className="flex min-h-[380px] flex-col items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
                    <p className="text-sm text-[var(--text-muted)]">Could not load trending products right now.</p>
                    <button
                      type="button"
                      onClick={() => ensureSlideLoaded(slot.idx)}
                      className="mt-3 rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-bold text-white"
                    >
                      Retry
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
                    {Array.from({ length: Math.max(1, end - start) }, (_, i) => (
                      <div
                        key={i}
                        className="h-[460px] animate-pulse rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)]"
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function HomeView({
  settings,
  homeData,
  loading,
  error,
  onRetry,
  onNavigate,
}: {
  settings: Settings;
  homeData?: HomeDataResponse;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onNavigate: (href: string) => void;
}) {
  const [searchInput, setSearchInput] = useState("");

  const featuredArticle = homeData?.featuredArticle ?? null;
  const latestArticles = homeData?.latestArticles ?? [];
  const homeLivingArticles = homeData?.homeLivingArticles ?? [];
  const featuredProducts = homeData?.featuredProducts ?? [];
  const totalArticles = homeData?.totalArticles ?? 0;

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (homeData?.categoryCounts) {
      for (const [slug, count] of Object.entries(homeData.categoryCounts)) {
        map.set(slug, count);
      }
    }
    return map;
  }, [homeData?.categoryCounts]);

  return (
    <main id="main-content" className="mx-auto max-w-6xl px-4 pb-16">
      {/* 1. Editorial Hero */}
      <section className="border-b border-[var(--border)] py-12 text-center sm:py-16">
        <span className="kicker">Curated Shopping &amp; Gift Guides</span>
        <h1 className="font-display mx-auto mt-5 max-w-3xl text-[38px] leading-[1.08] text-[var(--text)] sm:text-5xl">
          Thoughtful Buying Guides &amp; Curated Amazon Finds
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-[var(--text-muted)]">{settings.tagline}</p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          {featuredArticle && (
            <AppLink
              href={articleHref(featuredArticle.slug)}
              onNavigate={onNavigate}
              className="inline-flex min-h-[46px] items-center rounded-full bg-[var(--accent)] px-7 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[var(--accent-dark)]"
            >
              Read Featured Guide →
            </AppLink>
          )}
          <AppLink
            href="/blog/"
            onNavigate={onNavigate}
            className="inline-flex min-h-[46px] items-center rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-7 py-3 text-sm font-bold text-[var(--text)] transition hover:border-[var(--accent)]"
          >
            Browse All Guides
          </AppLink>
        </div>

        {/* Inline search bar submitting cleanly to /search/?q=... */}
        <form
          action="/search/"
          method="get"
          onSubmit={(e) => {
            e.preventDefault();
            const q = searchInput.trim();
            onNavigate(q ? `/search/?q=${encodeURIComponent(q)}` : "/search/");
          }}
          className="mx-auto mt-8 flex max-w-xl items-center gap-2"
        >
          <label htmlFor="home-search" className="sr-only">
            Search buying guides
          </label>
          <input
            id="home-search"
            name="q"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search espresso makers, cookware, gift ideas…"
            className="w-full rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-5 py-2.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            className="shrink-0 rounded-full bg-[var(--text)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[var(--accent)]"
          >
            Search
          </button>
        </form>
      </section>

      <div className="mt-8">
        <AdSlot code={settings.headerAdCode} enabled={settings.adsEnabled} label="Header advertisement" />
      </div>

      {loading && <p className="py-12 text-center text-[var(--text-muted)]">Loading guides…</p>}

      {error && (
        <div className="my-10 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
          <p className="text-[var(--text-muted)]">Articles could not be loaded right now.</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-bold text-white"
          >
            Try again
          </button>
        </div>
      )}

      {/* 2. Featured Guide Spotlight */}
      {featuredArticle && (
        <section className="mt-10" aria-labelledby="featured-heading">
          <div className="flex items-baseline justify-between gap-2 border-b border-[var(--border)] pb-3">
            <h2 id="featured-heading" className="font-display text-2xl sm:text-3xl">
              Featured Buying Guide
            </h2>
            <AppLink href="/blog/" onNavigate={onNavigate} className="text-sm font-semibold text-[var(--accent-soft)] hover:underline">
              All guides →
            </AppLink>
          </div>
          <article className="mt-6 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
            <div className="grid md:grid-cols-2">
              <AppLink
                href={articleHref(featuredArticle.slug)}
                onNavigate={onNavigate}
                aria-label={featuredArticle.title}
                className="block bg-[var(--surface-alt)]"
              >
                <CoverImage
                  article={featuredArticle}
                  eager
                  width={1200}
                  height={750}
                  sizes="(max-width: 768px) 100vw, 560px"
                  className="aspect-[16/10] h-full w-full"
                />
              </AppLink>
              <div className="flex flex-col justify-center p-6 sm:p-8">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-[0.14em]">
                  <span className="rounded-full bg-[var(--accent-tint)] px-2.5 py-0.5 text-[var(--accent-soft)]">
                    Featured
                  </span>
                  <AppLink
                    href={categoryHref(featuredArticle.category)}
                    onNavigate={onNavigate}
                    className="text-[var(--text-muted)] hover:text-[var(--accent)] hover:underline"
                  >
                    {featuredArticle.category}
                  </AppLink>
                </div>
                <h3 className="mt-3 font-display text-3xl leading-tight sm:text-4xl">
                  <AppLink
                    href={articleHref(featuredArticle.slug)}
                    onNavigate={onNavigate}
                    className="hover:text-[var(--accent)]"
                  >
                    {featuredArticle.title}
                  </AppLink>
                </h3>
                {featuredArticle.excerpt && (
                  <p className="mt-3 leading-relaxed text-[var(--text-muted)]">{featuredArticle.excerpt}</p>
                )}
                <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                  <time dateTime={featuredArticle.createdAt}>{formatDate(featuredArticle.createdAt)}</time>
                  <span>· {articleReadTime(featuredArticle)} min read</span>
                  {featuredArticle.productCount > 0 && (
                    <span>· {featuredArticle.productCount} Amazon picks inside</span>
                  )}
                </div>
                <AppLink
                  href={articleHref(featuredArticle.slug)}
                  onNavigate={onNavigate}
                  className="mt-6 inline-flex w-fit items-center rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white transition hover:bg-[var(--accent-dark)]"
                >
                  Read the guide →
                </AppLink>
              </div>
            </div>
          </article>
        </section>
      )}

      {/* 3. Featured Categories */}
      <section className="mt-14" aria-labelledby="categories-heading">
        <div className="flex items-baseline justify-between gap-4 border-b border-[var(--border)] pb-3">
          <h2 id="categories-heading" className="font-display text-2xl sm:text-3xl">
            Explore Categories
          </h2>
          <AppLink href="/blog/" onNavigate={onNavigate} className="text-sm font-semibold text-[var(--accent-soft)] hover:underline">
            Browse archive →
          </AppLink>
        </div>
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {PRIMARY_TAXONOMY.map((group) => {
            const count = categoryCounts.get(group.slug) ?? 0;
            return (
              <div
                key={group.slug}
                className="flex flex-col rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] transition hover:border-[var(--border-strong)]"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-xl">
                    <AppLink
                      href={`/category/${group.slug}/`}
                      onNavigate={onNavigate}
                      className="hover:text-[var(--accent)]"
                    >
                      {group.name}
                    </AppLink>
                  </h3>
                  <span className="rounded-full bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-muted)]">
                    {count > 0 ? `${count} guide${count === 1 ? "" : "s"}` : "Upcoming"}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">{group.blurb}</p>
                <AppLink
                  href={`/category/${group.slug}/`}
                  onNavigate={onNavigate}
                  className="mt-auto pt-4 text-sm font-bold text-[var(--accent-soft)] hover:underline"
                >
                  Explore {group.name} →
                </AppLink>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Trending Amazon Finds (real DB products linked to published guides) */}
      {featuredProducts.length > 0 && (
        <TrendingProductsCarousel
          initialProducts={featuredProducts}
          totalProducts={homeData?.featuredProductsTotal ?? featuredProducts.length}
          tag={settings.amazonTag}
          onNavigate={onNavigate}
        />
      )}

      {/* 5. Latest Articles */}
      {latestArticles.length > 0 && (
        <section className="mt-14" aria-labelledby="latest-heading">
          <div className="flex items-baseline justify-between gap-2 border-b border-[var(--border)] pb-3">
            <h2 id="latest-heading" className="font-display text-2xl sm:text-3xl">
              Latest Buying Guides
            </h2>
            <AppLink href="/blog/" onNavigate={onNavigate} className="text-sm font-semibold text-[var(--accent-soft)] hover:underline">
              View all ({totalArticles}) →
            </AppLink>
          </div>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {latestArticles.map((a) => (
              <ArticleCard key={a.id} article={a} onNavigate={onNavigate} />
            ))}
          </div>
        </section>
      )}

      {/* 6. Home & Living Spotlight + Editorial Pillars */}
      {homeLivingArticles.length > 0 && (
        <section className="mt-14" aria-labelledby="home-living-heading">
          <div className="flex items-baseline justify-between gap-2 border-b border-[var(--border)] pb-3">
            <h2 id="home-living-heading" className="font-display text-2xl sm:text-3xl">
              Home &amp; Kitchen Guides
            </h2>
            <AppLink
              href="/category/home-and-living/"
              onNavigate={onNavigate}
              className="text-sm font-semibold text-[var(--accent-soft)] hover:underline"
            >
              All Home &amp; Living →
            </AppLink>
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {homeLivingArticles.slice(0, 4).map((a) => (
              <article
                key={a.id}
                className="flex items-center gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]"
              >
                <AppLink href={articleHref(a.slug)} onNavigate={onNavigate} aria-label={a.title} className="shrink-0">
                  <CoverImage
                    article={a}
                    className="h-20 w-24 rounded-lg border border-[var(--border)]"
                    width={192}
                    height={160}
                    sizes="96px"
                  />
                </AppLink>
                <div className="min-w-0">
                  <AppLink
                    href={categoryHref(a.category)}
                    onNavigate={onNavigate}
                    className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--accent-soft)] hover:underline"
                  >
                    {a.category}
                  </AppLink>
                  <h3 className="mt-1 font-display text-lg leading-snug">
                    <AppLink href={articleHref(a.slug)} onNavigate={onNavigate} className="hover:text-[var(--accent)]">
                      {a.title}
                    </AppLink>
                  </h3>
                  <p className="mt-1 line-clamp-2 text-xs text-[var(--text-muted)]">{a.excerpt}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* 7. About Celebrations Stuff */}
      <section
        className="mt-14 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-card)] sm:p-8"
        aria-labelledby="about-strip-heading"
      >
        <div className="grid gap-6 md:grid-cols-[1.4fr_1fr] md:items-center">
          <div>
            <span className="kicker">About Our Editorial Standards</span>
            <h2 id="about-strip-heading" className="font-display mt-3 text-2xl sm:text-3xl">
              Practical Shopping Guides, Built Without Fluff
            </h2>
            <p className="mt-3 leading-relaxed text-[var(--text-muted)]">
              Every guide on {settings.siteName} focuses on practical comparisons, clear buying criteria, and direct links to live Amazon product pages so you can verify current pricing and availability before buying.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <AppLink
                href="/about/"
                onNavigate={onNavigate}
                className="rounded-full bg-[var(--text)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[var(--accent)]"
              >
                About Celebrations Stuff
              </AppLink>
              <AppLink
                href="/affiliate-disclosure/"
                onNavigate={onNavigate}
                className="rounded-full border border-[var(--border-strong)] px-5 py-2.5 text-sm font-bold text-[var(--text)] hover:border-[var(--accent)]"
              >
                Affiliate Disclosure
              </AppLink>
            </div>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] p-5 text-sm text-[var(--text-muted)]">
            <h3 className="font-display text-lg text-[var(--text)]">Reader Transparency</h3>
            <p className="mt-2 leading-relaxed">{settings.disclosure}</p>
          </div>
        </div>
      </section>

      <div className="mt-10">
        <AdSlot code={settings.footerAdCode} enabled={settings.adsEnabled} label="Footer advertisement" />
      </div>
    </main>
  );
}

function buildBlogHref(page: number, category: string): string {
  const params = new URLSearchParams();
  if (category && category !== "all") params.set("category", category);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/blog/?${qs}` : "/blog/";
}

function BlogArchiveView({
  settings,
  page,
  selectedCat,
  ssrCategories,
  ssrArchive,
  onCategoriesLoaded,
  onNavigate,
}: {
  settings: Settings;
  page: number;
  selectedCat: string;
  ssrCategories: string[];
  ssrArchive?: SsrInitialData["archivePage"];
  onCategoriesLoaded: (cats: string[]) => void;
  onNavigate: (href: string) => void;
}) {
  const matchedSsr =
    ssrArchive && ssrArchive.page === page && ssrArchive.category === selectedCat ? ssrArchive : undefined;

  const query = useQuery({
    queryKey: ["public-articles", "archive", page, selectedCat],
    queryFn: () =>
      api.listPublicArticles({
        page,
        limit: BLOG_PAGE_SIZE,
        ...(selectedCat !== "all" ? { category: selectedCat } : {}),
      }),
    initialData: matchedSsr
      ? {
          articles: matchedSsr.articles,
          categories: ssrCategories,
          popular: [],
          total: matchedSsr.total,
          totalAll: matchedSsr.totalAll,
          page: matchedSsr.page,
          totalPages: matchedSsr.totalPages,
        }
      : undefined,
    initialDataUpdatedAt: matchedSsr ? Date.now() : 0,
  });

  useEffect(() => {
    if (query.data?.categories?.length) {
      onCategoriesLoaded(query.data.categories);
    }
  }, [query.data?.categories, onCategoriesLoaded]);

  const paged = query.data?.articles ?? [];
  const activeCategories = query.data?.categories?.length ? query.data.categories : ssrCategories;
  const totalPages = Math.max(1, query.data?.totalPages ?? 1);
  const currentPage = Math.min(page, totalPages);
  const totalAll = query.data?.totalAll ?? query.data?.total ?? paged.length;

  return (
    <main id="main-content" className="mx-auto max-w-6xl px-4 pb-16 pt-8">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Blog" }]} onNavigate={onNavigate} />

      <header className="mt-4 border-b border-[var(--border)] pb-8">
        <span className="kicker">Editorial Archive</span>
        <h1 className="font-display mt-4 text-4xl leading-tight sm:text-5xl">All Buying Guides &amp; Articles</h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-[var(--text-muted)]">
          Browse every published gift guide, kitchen comparison, and Amazon product roundup in one place.
        </p>

        {activeCategories.length > 0 && (
          <div className="mt-6 flex flex-wrap gap-2" aria-label="Filter by category">
            <AppLink
              href="/blog/"
              onNavigate={onNavigate}
              className={`rounded-full px-4 py-2 text-sm font-semibold ${
                selectedCat === "all"
                  ? "bg-[var(--accent)] text-white"
                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              }`}
            >
              All ({totalAll})
            </AppLink>
            {activeCategories.map((cat) => (
              <AppLink
                key={cat}
                href={buildBlogHref(1, cat)}
                onNavigate={onNavigate}
                className={`rounded-full px-4 py-2 text-sm font-semibold ${
                  selectedCat.toLowerCase() === cat.toLowerCase()
                    ? "bg-[var(--accent)] text-white"
                    : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                }`}
              >
                {cat}
              </AppLink>
            ))}
          </div>
        )}
      </header>

      <div className="mt-6">
        <AdSlot code={settings.headerAdCode} enabled={settings.adsEnabled} label="Blog archive advertisement" />
      </div>

      {query.isPending && <p className="py-14 text-center text-[var(--text-muted)]">Loading articles…</p>}
      {query.isError && (
        <div className="py-14 text-center">
          <p className="text-[var(--text-muted)]">Could not load articles.</p>
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="mt-3 rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-bold text-white"
          >
            Try again
          </button>
        </div>
      )}

      {!query.isPending && !query.isError && paged.length > 0 && (
        <section className="mt-8" id="blog-grid" aria-label="Published articles">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {paged.map((a) => (
              <ArticleCard key={a.id} article={a} onNavigate={onNavigate} />
            ))}
          </div>
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            buildHref={(p) => buildBlogHref(p, selectedCat)}
            onNavigate={onNavigate}
            onChange={(p) => {
              onNavigate(buildBlogHref(p, selectedCat));
              scrollToId("blog-grid");
            }}
            label="Blog pagination"
          />
        </section>
      )}
    </main>
  );
}

function CategoryView({
  slug,
  page,
  settings,
  ssrCategories,
  ssrCategory,
  onCategoriesLoaded,
  onNavigate,
}: {
  slug: string;
  page: number;
  settings: Settings;
  ssrCategories: string[];
  ssrCategory?: SsrInitialData["categoryPage"];
  onCategoriesLoaded: (cats: string[]) => void;
  onNavigate: (href: string) => void;
}) {
  const matchedSsr = ssrCategory && ssrCategory.slug === slug && ssrCategory.page === page ? ssrCategory : undefined;

  const query = useQuery({
    queryKey: ["public-articles", "category", slug, page],
    queryFn: () => api.listPublicArticles({ categorySlug: slug, page, limit: CATEGORY_PAGE_SIZE }),
    initialData: matchedSsr
      ? {
          articles: matchedSsr.articles,
          categories: ssrCategories,
          popular: [],
          total: matchedSsr.total,
          page: matchedSsr.page,
          totalPages: matchedSsr.totalPages,
        }
      : undefined,
    initialDataUpdatedAt: matchedSsr ? Date.now() : 0,
  });

  useEffect(() => {
    if (query.data?.categories?.length) {
      onCategoriesLoaded(query.data.categories);
    }
  }, [query.data?.categories, onCategoriesLoaded]);

  const activeCategories = query.data?.categories?.length ? query.data.categories : ssrCategories;
  const paged = query.data?.articles ?? [];
  const totalCount = query.data?.total ?? paged.length;
  const totalPages = Math.max(1, query.data?.totalPages ?? 1);
  const currentPage = Math.min(page, totalPages);
  const loading = query.isPending;
  const error = query.isError;

  const catDef: CategoryDef | null = useMemo(() => {
    if (matchedSsr?.catDef) return matchedSsr.catDef;
    const found = findCategoryBySlugOrName(slug);
    if (found) return found;
    const matchedCat = activeCategories.find((c) => slugifyCategory(c) === slug);
    if (matchedCat) {
      return {
        name: matchedCat,
        slug: slugifyCategory(matchedCat),
        blurb: `Curated guides and Amazon recommendations in ${matchedCat}.`,
      };
    }
    return null;
  }, [matchedSsr?.catDef, slug, activeCategories]);

  const parentGroup = catDef ? parentGroupForCategory(catDef) : null;
  const activeSubcategories = useMemo(() => {
    if (!parentGroup) return [];
    const activeLower = new Set(activeCategories.map((c) => c.trim().toLowerCase()));
    return parentGroup.subcategories.filter((sub) => activeLower.has(sub.name.toLowerCase()));
  }, [parentGroup, activeCategories]);

  useEffect(() => {
    if (loading || !catDef) return;
    const base = window.location.origin;
    const baseCanonical = `${base}/category/${catDef.slug}/`;
    const canonical = currentPage > 1 ? `${baseCanonical}?page=${currentPage}` : baseCanonical;
    const isIndexable = totalCount > 0;
    setDocumentMeta({
      title:
        currentPage > 1
          ? `${catDef.name} — Page ${currentPage} — Buying Guides & Finds`
          : `${catDef.name} — Buying Guides & Finds`,
      description: catDef.blurb,
      robots: isIndexable ? "index, follow" : "noindex, follow",
      canonical: isIndexable ? canonical : undefined,
      ogType: "website",
    });
    setJsonLd("collection", collectionJsonLd(catDef.name, catDef.blurb, baseCanonical));
    const crumbs = [
      { name: "Home", url: `${base}/` },
      ...(parentGroup && parentGroup.slug !== catDef.slug
        ? [{ name: parentGroup.name, url: `${base}/category/${parentGroup.slug}/` }]
        : []),
      { name: catDef.name, url: baseCanonical },
    ];
    setJsonLd("breadcrumbs", breadcrumbJsonLd(crumbs));
  }, [loading, catDef, parentGroup, totalCount, currentPage]);

  if (loading && !catDef) {
    return (
      <main id="main-content" className="mx-auto max-w-6xl px-4 py-16 text-center text-[var(--text-muted)]">
        Loading category…
      </main>
    );
  }

  if (!catDef) {
    return <NotFoundView onNavigate={onNavigate} />;
  }

  const crumbItems = [
    { label: "Home", href: "/" },
    ...(parentGroup && parentGroup.slug !== catDef.slug
      ? [{ label: parentGroup.name, href: `/category/${parentGroup.slug}/` }]
      : []),
    { label: catDef.name },
  ];

  const buildCategoryHref = (p: number) =>
    p > 1 ? `/category/${catDef.slug}/?page=${p}` : `/category/${catDef.slug}/`;

  return (
    <main id="main-content" className="mx-auto max-w-6xl px-4 pb-16 pt-8">
      <Breadcrumbs items={crumbItems} onNavigate={onNavigate} />

      <header className="mt-4 border-b border-[var(--border)] pb-8 text-center">
        <span className="kicker">{parentGroup && parentGroup.slug !== catDef.slug ? parentGroup.name : "Category"}</span>
        <h1 className="font-display mx-auto mt-4 max-w-2xl text-4xl leading-tight sm:text-5xl">{catDef.name}</h1>
        <p className="mx-auto mt-3 max-w-2xl leading-relaxed text-[var(--text-muted)]">{catDef.blurb}</p>

        {parentGroup && activeSubcategories.length > 0 && (
          <nav className="mt-6 flex flex-wrap justify-center gap-2" aria-label="Active subcategories">
            <AppLink
              href={`/category/${parentGroup.slug}/`}
              onNavigate={onNavigate}
              className={`rounded-full px-4 py-2 text-sm font-semibold ${
                catDef.slug === parentGroup.slug
                  ? "bg-[var(--accent)] text-white"
                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              }`}
            >
              All {parentGroup.name}
            </AppLink>
            {activeSubcategories.map((sub) => (
              <AppLink
                key={sub.slug}
                href={`/category/${sub.slug}/`}
                onNavigate={onNavigate}
                className={`rounded-full px-4 py-2 text-sm font-semibold ${
                  catDef.slug === sub.slug
                    ? "bg-[var(--accent)] text-white"
                    : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                }`}
              >
                {sub.name}
              </AppLink>
            ))}
          </nav>
        )}
      </header>

      <div className="mt-6">
        <AdSlot code={settings.headerAdCode} enabled={settings.adsEnabled} label="Category advertisement" />
      </div>

      {error && (
        <div className="py-12 text-center">
          <p className="text-[var(--text-muted)]">Category articles could not be loaded.</p>
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="mt-3 rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-bold text-white"
          >
            Try again
          </button>
        </div>
      )}

      {!loading && !error && totalCount === 0 && (
        <section className="mx-auto my-12 max-w-xl rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
          <h2 className="font-display text-2xl">Editorial Guides Coming Soon</h2>
          <p className="mt-3 text-sm leading-relaxed text-[var(--text-muted)]">
            We are actively preparing buying guides for <strong>{catDef.name}</strong>. In the meantime, browse our published guides across Home &amp; Living and the main blog archive.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <AppLink
              href="/category/home-and-living/"
              onNavigate={onNavigate}
              className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-white"
            >
              Explore Home &amp; Living
            </AppLink>
            <AppLink
              href="/blog/"
              onNavigate={onNavigate}
              className="rounded-full border border-[var(--border-strong)] px-5 py-2.5 text-sm font-bold text-[var(--text)]"
            >
              Browse All Guides
            </AppLink>
          </div>
        </section>
      )}

      {paged.length > 0 && (
        <section className="mt-8" id="category-guides">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4">
            <h2 className="font-display text-2xl">
              {totalCount} guide{totalCount === 1 ? "" : "s"} in {catDef.name}
            </h2>
            <span className="text-sm text-[var(--text-muted)]">Newest published first</span>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {paged.map((a) => (
              <ArticleCard key={a.id} article={a} onNavigate={onNavigate} />
            ))}
          </div>
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            buildHref={buildCategoryHref}
            onNavigate={onNavigate}
            onChange={(p) => {
              onNavigate(buildCategoryHref(p));
              scrollToId("category-guides");
            }}
            label={`${catDef.name} pages`}
          />
        </section>
      )}
    </main>
  );
}

function ArticleView({
  slug,
  settings,
  initialDetail,
  onCategoriesLoaded,
  onNavigate,
}: {
  slug: string;
  settings: Settings;
  initialDetail?: SsrInitialData["articleDetail"];
  onCategoriesLoaded: (cats: string[]) => void;
  onNavigate: (href: string) => void;
}) {
  const matchedInitial = initialDetail && initialDetail.slug === slug ? initialDetail : undefined;
  const query = useQuery({
    queryKey: ["article", slug],
    queryFn: () => api.getArticle({ slug }),
    initialData: matchedInitial
      ? {
          article: matchedInitial.article,
          products: matchedInitial.products,
          related: matchedInitial.related,
          popular: matchedInitial.popular,
          referencedArticles: matchedInitial.referencedArticles,
        }
      : undefined,
    initialDataUpdatedAt: matchedInitial ? Date.now() : 0,
  });

  useEffect(() => {
    if (query.data?.categories?.length) {
      onCategoriesLoaded(query.data.categories);
    }
  }, [query.data?.categories, onCategoriesLoaded]);

  const article = query.data?.article ?? null;
  const products = query.data?.products ?? [];
  const related = query.data?.related ?? [];
  const popular = query.data?.popular ?? [];
  const referencedArticles = useMemo(
    () => [
      ...(query.data?.referencedArticles ?? []),
      ...related,
      ...popular,
    ],
    [query.data?.referencedArticles, related, popular],
  );

  useEffect(() => {
    if (query.isPending) return;
    clearAllJsonLd();
    if (!article) {
      setDocumentMeta({
        title: "Article Not Found (404)",
        description: "The requested article could not be found on Celebrations Stuff.",
        robots: "noindex, nofollow",
      });
      return;
    }
    const base = window.location.origin;
    const canonical = `${base}${articleHref(article.slug)}`;
    const catUrl = `${base}${categoryHref(article.category)}`;
    const desc = article.excerpt || `Read ${article.title} on Celebrations Stuff.`;
    setDocumentMeta({
      title: article.title,
      description: desc,
      canonical,
      robots: "index, follow",
      ogType: "article",
      ogImage: article.coverImageUrl || undefined,
      publishedTime: article.createdAt,
      modifiedTime: article.updatedAt,
      section: article.category,
    });
    setJsonLd(
      "article",
      articleJsonLd({
        title: article.title,
        description: desc,
        url: canonical,
        image: article.coverImageUrl || undefined,
        datePublished: article.createdAt,
        dateModified: article.updatedAt,
        category: article.category,
      }),
    );
    setJsonLd(
      "breadcrumbs",
      breadcrumbJsonLd([
        { name: "Home", url: `${base}/` },
        { name: article.category, url: catUrl },
        { name: article.title, url: canonical },
      ]),
    );
  }, [query.isPending, article]);

  if (query.isPending) {
    return (
      <main id="main-content" className="mx-auto max-w-6xl px-4 py-20 text-center text-[var(--text-muted)]">
        Loading buying guide…
      </main>
    );
  }

  if (!article) {
    return <NotFoundView onNavigate={onNavigate} />;
  }

  const tags = article.tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const catLink = categoryHref(article.category);
  const showUpdated = formatDate(article.updatedAt) !== formatDate(article.createdAt);

  return (
    <main id="main-content" className="mx-auto max-w-6xl px-4 pb-16 pt-8">
      <Breadcrumbs
        items={[{ label: "Home", href: "/" }, { label: article.category, href: catLink }, { label: article.title }]}
        onNavigate={onNavigate}
      />

      <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <article className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-[0.14em]">
            <AppLink href={catLink} onNavigate={onNavigate} className="text-[var(--accent-soft)] hover:underline">
              {article.category}
            </AppLink>
            <span className="text-[var(--text-muted)]" aria-hidden="true">
              ·
            </span>
            <span className="font-medium normal-case tracking-normal text-[var(--text-muted)]">
              Published <time dateTime={article.createdAt}>{formatDate(article.createdAt)}</time>
              {showUpdated && (
                <>
                  {" "}
                  · Updated <time dateTime={article.updatedAt}>{formatDate(article.updatedAt)}</time>
                </>
              )}{" "}
              · {readTime(article.content)} min read
            </span>
          </div>

          <h1 className="font-display mt-3 text-3xl leading-[1.12] text-[var(--text)] sm:text-[44px]">
            {article.title}
          </h1>

          {article.excerpt && (
            <p className="mt-4 text-lg leading-relaxed text-[var(--text-muted)]">{article.excerpt}</p>
          )}

          <p className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-3 text-xs leading-relaxed text-[var(--text-muted)]">
            {settings.disclosure}{" "}
            <AppLink
              href="/affiliate-disclosure/"
              onNavigate={onNavigate}
              className="font-semibold text-[var(--text)] underline underline-offset-2"
            >
              Read Affiliate Disclosure
            </AppLink>
          </p>

          <div className="mt-6 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)]">
            <CoverImage
              article={article}
              eager
              width={1200}
              height={675}
              sizes="(max-width: 1024px) 100vw, 760px"
              className="aspect-[16/9] w-full"
            />
          </div>

          <div className="mt-5">
            <AdSlot code={settings.headerAdCode} enabled={settings.adsEnabled} label="Article top advertisement" />
          </div>

          <ArticleContentWithInlineProducts
            article={article}
            products={products}
            settings={settings}
            allArticles={referencedArticles}
            onNavigate={onNavigate}
          />

          {tags.length > 0 && (
            <div className="mt-10 flex flex-wrap gap-2" aria-label="Topics">
              {tags.map((t) => (
                <AppLink
                  key={t}
                  href={`/search/?q=${encodeURIComponent(t)}`}
                  onNavigate={onNavigate}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--text)]"
                >
                  {t}
                </AppLink>
              ))}
            </div>
          )}
        </article>

        <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <div className="flex flex-col gap-6">
            <AdSlot code={settings.sidebarAdCode} enabled={settings.adsEnabled} label="Sidebar advertisement" />

            <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2 shadow-[var(--shadow-card)]">
              <h2 className="font-display border-b border-[var(--border)] py-3 text-lg">Popular Guides</h2>
              <div className="divide-y divide-[var(--border)]">
                {popular.length === 0 && <p className="py-4 text-sm text-[var(--text-muted)]">No guides yet.</p>}
                {popular.map((a) => (
                  <SidebarArticleRow key={a.id} article={a} onNavigate={onNavigate} />
                ))}
              </div>
            </section>

            {related.length > 0 && (
              <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2 shadow-[var(--shadow-card)]">
                <h2 className="font-display border-b border-[var(--border)] py-3 text-lg">Related Guides</h2>
                <div className="divide-y divide-[var(--border)]">
                  {related.map((a) => (
                    <SidebarArticleRow key={a.id} article={a} onNavigate={onNavigate} />
                  ))}
                </div>
              </section>
            )}

            <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] px-5 py-5">
              <h2 className="font-display text-lg">Editorial Note</h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
                Each guide highlights clear buying criteria and links directly to Amazon so you can check current pricing, specifications, and shipping options.
              </p>
              <AppLink
                href={catLink}
                onNavigate={onNavigate}
                className="mt-3 inline-block text-xs font-bold text-[var(--accent-soft)] hover:underline"
              >
                More in {article.category} →
              </AppLink>
            </section>
          </div>
        </aside>
      </div>

      <div className="mt-12">
        <AdSlot code={settings.footerAdCode} enabled={settings.adsEnabled} label="Footer advertisement" />
      </div>
    </main>
  );
}

function SearchView({
  initialQuery,
  ssrSearch,
  onNavigate,
}: {
  initialQuery: string;
  ssrSearch?: SsrInitialData["searchPage"];
  onNavigate: (href: string) => void;
}) {
  const [term, setTerm] = useState(initialQuery);
  useEffect(() => {
    setTerm(initialQuery);
  }, [initialQuery]);

  const trimmed = initialQuery.trim();
  const matchedSsr = ssrSearch && ssrSearch.query === trimmed ? ssrSearch : undefined;
  const query = useQuery({
    queryKey: ["public-articles", "search", trimmed],
    queryFn: () => api.listPublicArticles({ limit: trimmed ? 100 : 24, ...(trimmed ? { search: trimmed } : {}) }),
    initialData: matchedSsr
      ? { articles: matchedSsr.articles, categories: [], popular: [], total: matchedSsr.total }
      : undefined,
    initialDataUpdatedAt: matchedSsr ? Date.now() : 0,
  });

  const results = query.data?.articles ?? [];

  return (
    <main id="main-content" className="mx-auto max-w-6xl px-4 pb-16 pt-8">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Search" }]} onNavigate={onNavigate} />

      <header className="mt-4 border-b border-[var(--border)] pb-8">
        <h1 className="font-display text-4xl">Search Buying Guides</h1>
        <form
          action="/search/"
          method="get"
          onSubmit={(e) => {
            e.preventDefault();
            const q = term.trim();
            onNavigate(q ? `/search/?q=${encodeURIComponent(q)}` : "/search/");
          }}
          className="mt-5 flex max-w-2xl flex-wrap gap-2 sm:flex-nowrap"
        >
          <label htmlFor="search-page-input" className="sr-only">
            Search keywords
          </label>
          <input
            id="search-page-input"
            name="q"
            type="search"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search articles, products, or categories…"
            className="w-full rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-5 py-2.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            className="rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-bold text-white hover:bg-[var(--accent-dark)]"
          >
            Search
          </button>
        </form>
      </header>

      {query.isPending && <p className="py-12 text-center text-[var(--text-muted)]">Searching guides…</p>}

      {query.isSuccess && (
        <section className="mt-8" aria-label="Search results">
          <p className="mb-5 text-sm text-[var(--text-muted)]">
            {trimmed
              ? `${results.length} result${results.length === 1 ? "" : "s"} for “${trimmed}”`
              : `Showing ${results.length} published guide${results.length === 1 ? "" : "s"}`}
          </p>
          {results.length === 0 ? (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
              <h2 className="font-display text-2xl">No matching guides found</h2>
              <p className="mt-2 text-sm text-[var(--text-muted)]">
                Try another keyword or browse all published guides.
              </p>
              <AppLink
                href="/blog/"
                onNavigate={onNavigate}
                className="mt-5 inline-block rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-white"
              >
                Browse All Guides
              </AppLink>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {results.map((a) => (
                <ArticleCard key={a.id} article={a} onNavigate={onNavigate} />
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}

function ContactView({ onNavigate }: { onNavigate: (href: string) => void }) {
  const [form, setForm] = useState({ name: "", email: "", message: "" });
  const send = useMutation({
    mutationFn: async () =>
      await api.submitContactMessage({
        name: form.name.trim(),
        email: form.email.trim(),
        message: form.message.trim(),
      }),
    onSuccess: () => setForm({ name: "", email: "", message: "" }),
  });

  const inputCls =
    "w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
  const labelCls = "mb-1.5 block text-xs font-bold uppercase tracking-[0.12em] text-[var(--text-muted)]";

  return (
    <main id="main-content" className="mx-auto max-w-3xl px-4 pb-16 pt-8">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Contact Us" }]} onNavigate={onNavigate} />

      <header className="mt-4 border-b border-[var(--border)] pb-8">
        <span className="kicker">Get in Touch</span>
        <h1 className="font-display mt-4 text-4xl leading-tight sm:text-5xl">Contact Us</h1>
        <p className="mt-3 leading-relaxed text-[var(--text-muted)]">
          Questions about a guide, a product recommendation, or a topic suggestion? Send us a message and our team will review it.
        </p>
      </header>

      {send.isSuccess ? (
        <div className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
          <h2 className="font-display text-2xl">Message sent</h2>
          <p className="mt-2 text-[var(--text-muted)]">
            Thank you for reaching out. We have received your message and will reply using the email address provided.
          </p>
          <button
            type="button"
            onClick={() => send.reset()}
            className="mt-4 rounded-full border border-[var(--border-strong)] px-5 py-2.5 text-sm font-bold"
          >
            Send another message
          </button>
        </div>
      ) : (
        <form
          className="mt-8 flex flex-col gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (form.name.trim() && form.email.trim() && form.message.trim()) send.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="c-name">
                Your name *
              </label>
              <input
                id="c-name"
                className={inputCls}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Your name"
                required
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="c-email">
                Email address *
              </label>
              <input
                id="c-email"
                className={inputCls}
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="you@example.com"
                required
              />
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="c-message">
              Message *
            </label>
            <textarea
              id="c-message"
              className={inputCls}
              rows={6}
              value={form.message}
              onChange={(e) => setForm({ ...form, message: e.target.value })}
              placeholder="How can we help?"
              required
              maxLength={2000}
            />
          </div>
          {send.isError && (
            <p role="alert" className="rounded-lg bg-[var(--danger-bg)] px-3 py-2 text-sm font-medium text-[var(--danger)]">
              {send.error instanceof ApiError ? send.error.message : "Could not send your message. Please try again."}
            </p>
          )}
          <button
            type="submit"
            disabled={!form.name.trim() || !form.email.trim() || !form.message.trim() || send.isPending}
            className="w-fit rounded-full bg-[var(--accent)] px-7 py-3 text-sm font-bold text-white transition hover:bg-[var(--accent-dark)] disabled:opacity-50"
          >
            {send.isPending ? "Sending…" : "Send message"}
          </button>
        </form>
      )}
    </main>
  );
}

function StaticPageView({
  page,
  onNavigate,
}: {
  page: Exclude<StaticPageKey, "contact">;
  onNavigate: (href: string) => void;
}) {
  const copy = STATIC_PAGES[page];
  return (
    <main id="main-content" className="mx-auto max-w-3xl px-4 pb-16 pt-8">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: copy.metaTitle }]} onNavigate={onNavigate} />

      <article className="mt-4">
        <header className="border-b border-[var(--border)] pb-8">
          <span className="kicker">Celebrations Stuff</span>
          <h1 className="font-display mt-4 text-4xl leading-tight sm:text-5xl">{copy.title}</h1>
          <p className="mt-4 text-lg leading-relaxed text-[var(--text-muted)]">{copy.intro}</p>
        </header>
        <div className="mt-8 flex flex-col gap-8">
          {copy.sections.map((s) => (
            <section key={s.heading}>
              <h2 className="font-display border-b border-[var(--border)] pb-2 text-2xl">{s.heading}</h2>
              {s.body.map((p, i) => (
                <p key={i} className="mt-3 leading-relaxed text-[var(--text-muted)]">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </div>
      </article>
    </main>
  );
}

function NotFoundView({ onNavigate }: { onNavigate: (href: string) => void }) {
  return (
    <main id="main-content" className="mx-auto max-w-2xl px-4 py-20 text-center">
      <span className="kicker">Error 404</span>
      <h1 className="font-display mt-4 text-4xl sm:text-5xl">Page Not Found</h1>
      <p className="mt-4 leading-relaxed text-[var(--text-muted)]">
        The page you requested may have moved or does not exist. Explore our homepage or browse all published buying guides.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <AppLink
          href="/"
          onNavigate={onNavigate}
          className="rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white hover:bg-[var(--accent-dark)]"
        >
          Return to Homepage
        </AppLink>
        <AppLink
          href="/blog/"
          onNavigate={onNavigate}
          className="rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-6 py-3 text-sm font-bold text-[var(--text)]"
        >
          Browse All Guides
        </AppLink>
      </div>
    </main>
  );
}

/* ---------------- root application ---------------- */

const FALLBACK_SETTINGS: Settings = {
  siteName: "Celebrations Stuff",
  tagline: "Thoughtful gift guides, verified Amazon picks, and celebration ideas for life's most special moments.",
  amazonTag: "celebratio0f9-20",
  adsEnabled: true,
  headerAdCode: "",
  sidebarAdCode: "",
  inArticleAdCode: "",
  footerAdCode: "",
  disclosure:
    "As an Amazon Associate, this site earns from qualifying purchases. Prices and availability are accurate as of the date/time indicated and are subject to change.",
};

interface SsrInitialData {
  settings?: Settings;
  activeCategories?: string[];
  homePage?: HomeDataResponse;
  archivePage?: {
    articles: ArticleSummary[];
    page: number;
    totalPages: number;
    total: number;
    totalAll: number;
    category: string;
  };
  categoryPage?: {
    slug: string;
    catDef: CategoryDef;
    articles: ArticleSummary[];
    page: number;
    totalPages: number;
    total: number;
  };
  searchPage?: {
    query: string;
    articles: ArticleSummary[];
    total: number;
  };
  articleDetail?: {
    slug: string;
    article: Article | null;
    products: Product[];
    related: ArticleSummary[];
    popular?: ArticleSummary[];
    referencedArticles?: ArticleSummary[];
  };
}

function readSsrInitialData(): SsrInitialData | null {
  try {
    const el = document.getElementById("__CS_DATA__");
    if (!el?.textContent) return null;
    return JSON.parse(el.textContent) as SsrInitialData;
  } catch {
    return null;
  }
}

export function App() {
  const [route, setRoute] = useState<RouteState>(() => parseLocation());
  const [ssrData] = useState<SsrInitialData | null>(() => readSsrInitialData());
  const [activeCategories, setActiveCategories] = useState<string[]>(() => ssrData?.activeCategories ?? []);

  const handleCategoriesLoaded = useCallback((cats: string[]) => {
    if (!cats || cats.length === 0) return;
    setActiveCategories((prev) => {
      if (prev.length === cats.length && prev.every((v, i) => v === cats[i])) return prev;
      return cats;
    });
  }, []);

  const navigate = useCallback((href: string, replace = false) => {
    const target = new URL(href, window.location.origin);
    const nextUrl = `${target.pathname}${target.search}`;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      if (replace) window.history.replaceState(null, "", nextUrl);
      else window.history.pushState(null, "", nextUrl);
    }
    setRoute(parseLocation());
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(parseLocation());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings({}),
    initialData: ssrData?.settings ? { settings: ssrData.settings } : undefined,
    initialDataUpdatedAt: ssrData?.settings ? Date.now() : 0,
  });

  const homeQuery = useQuery({
    queryKey: ["public-articles", "home"],
    queryFn: () => api.getHomeData({ trendingLimit: 6 }),
    enabled: route.kind === "home",
    initialData: route.kind === "home" ? ssrData?.homePage : undefined,
    initialDataUpdatedAt: route.kind === "home" && ssrData?.homePage ? Date.now() : 0,
  });

  useEffect(() => {
    if (homeQuery.data?.activeCategories?.length) {
      handleCategoriesLoaded(homeQuery.data.activeCategories);
    }
  }, [homeQuery.data?.activeCategories, handleCategoriesLoaded]);

  const settings: Settings = settingsQuery.data?.settings ?? FALLBACK_SETTINGS;
  const activeCategoryNames = useMemo(
    () => new Set(activeCategories.map((c) => c.trim().toLowerCase())),
    [activeCategories],
  );

  // Centralized route SEO (ArticleView and CategoryView manage their own richer data-driven metadata).
  useEffect(() => {
    if (route.kind === "article" || route.kind === "category") return;
    clearAllJsonLd();
    const base = window.location.origin;

    if (route.kind === "home") {
      setDocumentMeta({
        title: settings.siteName,
        description: settings.tagline,
        canonical: `${base}/`,
        robots: "index, follow",
        ogType: "website",
      });
      setJsonLd("website", websiteJsonLd(settings.tagline));
      setJsonLd("organization", organizationJsonLd());
    } else if (route.kind === "blog") {
      const desc =
        "Browse all editorial buying guides, gift roundups, kitchen essentials, and curated Amazon recommendations from Celebrations Stuff.";
      const isFiltered = route.category !== "all";
      const canonical = route.page > 1 ? `${base}/blog/?page=${route.page}` : `${base}/blog/`;
      setDocumentMeta({
        title: route.page > 1 ? `Blog & All Buying Guides — Page ${route.page}` : "Blog & All Buying Guides",
        description: desc,
        canonical: isFiltered ? undefined : canonical,
        robots: isFiltered ? "noindex, follow" : "index, follow",
      });
      setJsonLd("collection", collectionJsonLd("Blog & All Buying Guides", desc, canonical));
      setJsonLd("breadcrumbs", breadcrumbJsonLd([{ name: "Home", url: `${base}/` }, { name: "Blog", url: `${base}/blog/` }]));
    } else if (route.kind === "search") {
      setDocumentMeta({
        title: route.query ? `Search: ${route.query}` : "Search Guides",
        description: "Search Celebrations Stuff buying guides and curated Amazon finds.",
        robots: "noindex, follow",
      });
    } else if (route.kind === "page") {
      if (route.page === "contact") {
        const desc =
          "Contact the Celebrations Stuff editorial team with questions about a guide, product suggestion, or site feedback.";
        setDocumentMeta({
          title: "Contact Us",
          description: desc,
          canonical: `${base}/contact/`,
          robots: "index, follow",
        });
        setJsonLd("page", pageJsonLd("ContactPage", "Contact Us", desc, `${base}/contact/`));
        setJsonLd("breadcrumbs", breadcrumbJsonLd([{ name: "Home", url: `${base}/` }, { name: "Contact Us", url: `${base}/contact/` }]));
      } else {
        const copy = STATIC_PAGES[route.page];
        const url = `${base}/${route.page}/`;
        setDocumentMeta({
          title: copy.metaTitle,
          description: copy.description,
          canonical: url,
          robots: "index, follow",
        });
        setJsonLd("page", pageJsonLd(copy.schemaType, copy.title, copy.description, url));
        setJsonLd("breadcrumbs", breadcrumbJsonLd([{ name: "Home", url: `${base}/` }, { name: copy.metaTitle, url }]));
      }
    } else if (route.kind === "admin") {
      setDocumentMeta({
        title: route.mode === "login" ? "Admin Sign In" : "Admin Dashboard",
        description: "Private administration workspace for Celebrations Stuff.",
        robots: "noindex, nofollow",
      });
    } else if (route.kind === "not-found") {
      setDocumentMeta({
        title: "Page Not Found (404)",
        description: "The requested page could not be found on Celebrations Stuff.",
        robots: "noindex, nofollow",
      });
    }
  }, [route, settings.siteName, settings.tagline]);

  if (route.kind === "admin") {
    return (
      <Suspense
        fallback={
          <main className="mx-auto max-w-6xl px-4 py-20 text-center text-[var(--text-muted)]">
            Loading admin workspace…
          </main>
        }
      >
        <AdminPanel mode={route.mode} settings={settings} onNavigate={navigate} />
      </Suspense>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      <SiteHeader
        settings={settings}
        currentPath={window.location.pathname}
        activeCategoryNames={activeCategoryNames}
        onNavigate={navigate}
      />
      <div className="flex-1">
        {route.kind === "home" && (
          <HomeView
            settings={settings}
            homeData={homeQuery.data}
            loading={homeQuery.isPending}
            error={homeQuery.isError}
            onRetry={() => void homeQuery.refetch()}
            onNavigate={navigate}
          />
        )}
        {route.kind === "blog" && (
          <BlogArchiveView
            settings={settings}
            page={route.page}
            selectedCat={route.category}
            ssrCategories={activeCategories}
            ssrArchive={ssrData?.archivePage}
            onCategoriesLoaded={handleCategoriesLoaded}
            onNavigate={navigate}
          />
        )}
        {route.kind === "category" && (
          <CategoryView
            key={`${route.slug}-${route.page}`}
            slug={route.slug}
            page={route.page}
            settings={settings}
            ssrCategories={activeCategories}
            ssrCategory={ssrData?.categoryPage}
            onCategoriesLoaded={handleCategoriesLoaded}
            onNavigate={navigate}
          />
        )}
        {route.kind === "article" && (
          <ArticleView
            key={route.slug}
            slug={route.slug}
            settings={settings}
            initialDetail={ssrData?.articleDetail}
            onCategoriesLoaded={handleCategoriesLoaded}
            onNavigate={navigate}
          />
        )}
        {route.kind === "search" && (
          <SearchView initialQuery={route.query} ssrSearch={ssrData?.searchPage} onNavigate={navigate} />
        )}
        {route.kind === "page" && route.page === "contact" && <ContactView onNavigate={navigate} />}
        {route.kind === "page" && route.page !== "contact" && (
          <StaticPageView page={route.page} onNavigate={navigate} />
        )}
        {route.kind === "not-found" && <NotFoundView onNavigate={navigate} />}
      </div>
      <SiteFooter settings={settings} onNavigate={navigate} />
    </div>
  );
}
