import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, type ApiResponse } from "./api";
import { articleJsonLd, breadcrumbJsonLd, clearJsonLd, setDocumentMeta, setJsonLd } from "./seo";
import logoUrl from "./assets/logo.png";

type Article = ApiResponse<typeof api, "listPublicArticles">["articles"][number];
type Product = ApiResponse<typeof api, "getArticle">["products"][number];
type Settings = ApiResponse<typeof api, "getSettings">["settings"];
type ContactMessage = ApiResponse<typeof api, "listContactMessages">["messages"][number];

type PageKey = "about" | "contact" | "privacy" | "terms" | "disclosure";

type View =
  | { kind: "home" }
  | { kind: "article"; slug: string }
  | { kind: "category"; name: string }
  | { kind: "page"; page: PageKey }
  | { kind: "admin" };

/* ---------------- category taxonomy (owner-specified) ---------------- */

const TAXONOMY: { name: string; blurb: string; subs: string[] }[] = [
  {
    name: "Fashion & Style",
    blurb: "Clothing, shoes, bags and jewelry worth your money — everyday style picks and seasonal finds, all on Amazon.",
    subs: ["Women's Clothing", "Dresses & Outfits", "Shoes & Sneakers", "Handbags & Purses", "Jewelry & Accessories", "Seasonal Fashion", "Affordable Fashion Finds"],
  },
  {
    name: "Beauty & Personal Care",
    blurb: "Makeup, skincare, haircare and self-care essentials — the products people actually finish and rebuy.",
    subs: ["Makeup & Cosmetics", "Skincare Products", "Haircare & Styling Tools", "Perfumes & Fragrances", "Beauty Tools & Accessories", "Nail Care", "Self-Care Essentials"],
  },
  {
    name: "Home & Living",
    blurb: "Decor, bedding, kitchen and organization picks that make a house feel like home without overspending.",
    subs: ["Home Decor", "Bedroom Essentials", "Kitchen & Dining", "Home Organization", "Bathroom Accessories", "Furniture & Lighting", "Cleaning Essentials"],
  },
  {
    name: "Lifestyle & Wellness",
    blurb: "Daily essentials, fitness accessories and travel gear for a calmer, better-organized everyday life.",
    subs: ["Daily Essentials", "Fitness & Workout Accessories", "Travel Essentials", "Outdoor & Leisure", "Wellness Accessories", "Personal Organization"],
  },
  {
    name: "Gifts & Occasions",
    blurb: "Gift guides for every person and every occasion — birthdays, holidays, weddings and the just-because days.",
    subs: ["Gifts for Her", "Gifts for Him", "Birthday Gifts", "Christmas & Holiday Gifts", "Wedding & Anniversary Gifts", "Gifts Under $25", "Unique Gift Ideas"],
  },
  {
    name: "Tech & Gadgets",
    blurb: "Smart home gear, phone and desk accessories, and genuinely useful gadgets — no gimmicks.",
    subs: ["Smart Home Gadgets", "Phone Accessories", "Desk & Office Gadgets", "Travel Gadgets", "Electronics Accessories", "Useful Everyday Gadgets"],
  },
  {
    name: "Trending Finds",
    blurb: "What everyone is buying right now — viral finds, Amazon must-haves and new discoveries, checked before we list them.",
    subs: ["Amazon Must-Haves", "Viral TikTok Finds", "Trending Beauty Products", "Trending Fashion Finds", "Budget-Friendly Finds", "Popular Amazon Products", "New Product Discoveries"],
  },
];

const ALL_CATEGORY_NAMES: string[] = TAXONOMY.flatMap((g) => [g.name, ...g.subs]);

function taxonomyGroup(name: string) {
  return TAXONOMY.find((g) => g.name === name);
}

function parentGroupOf(name: string) {
  return TAXONOMY.find((g) => g.name === name || g.subs.includes(name));
}

/* ---------------- listing setup ---------------- */

/** Articles shown per page on category pages (owner-specified: 20). */
const CATEGORY_PAGE_SIZE = 20;
/** Articles shown per page in the homepage Latest Articles grid. */
const HOME_LATEST_PAGE_SIZE = 12;
/** How many owner-marked featured articles the homepage features at most. */
const HOME_FEATURED_LIMIT = 6;

/** Page list for the pager: all pages when few, otherwise 1 … window … last. */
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

/** Lower-cased set of category names an article can belong to for a page: the group itself plus its subcategories. */
function categorySetFor(name: string): Set<string> {
  const group = taxonomyGroup(name);
  const names = group ? [group.name, ...group.subs] : [name];
  return new Set(names.map((n) => n.toLowerCase()));
}

/* ---------------- helpers ---------------- */

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function readTime(content: string): number {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

/** Appends the site's Amazon Associates tag to any amazon.* link that lacks one. */
export function withTag(url: string, tag: string): string {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  const t = tag.trim();
  if (!t) return trimmed;
  try {
    const u = new URL(trimmed);
    if (!/amazon\./i.test(u.hostname)) return trimmed;
    if (!u.searchParams.get("tag")) u.searchParams.set("tag", t);
    return u.toString();
  } catch {
    return trimmed;
  }
}

function renderContent(content: string): ReactNode[] {
  const blocks = content.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return blocks.map((block, i) => {
    if (block.startsWith("### ")) return <h3 key={i}>{block.slice(4)}</h3>;
    if (block.startsWith("## ")) return <h2 key={i}>{block.slice(3)}</h2>;
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length > 0 && lines.every((l) => l.startsWith("- "))) {
      return (
        <ul key={i}>
          {lines.map((l, j) => (
            <li key={j}>{l.slice(2)}</li>
          ))}
        </ul>
      );
    }
    return <p key={i}>{block}</p>;
  });
}

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ---------------- hash routing + SEO ----------------
   The app keeps in-memory view state (no router), but every view maps to a
   hash route (#/article/<slug>, #/category/<name>, #/page/<key>, #/admin,
   #/) so refresh / bookmark / share work and the Express SPA fallback can
   serve index.html for any of them. */

function viewToHash(view: View): string {
  switch (view.kind) {
    case "home":
      return "#/";
    case "article":
      return `#/article/${encodeURIComponent(view.slug)}`;
    case "category":
      return `#/category/${encodeURIComponent(view.name)}`;
    case "page":
      return `#/page/${view.page}`;
    case "admin":
      return "#/admin";
  }
}

function parseHash(): View {
  const raw = window.location.hash.replace(/^#\/?/, "");
  if (!raw) return { kind: "home" };
  const [head, ...rest] = raw.split("/");
  const tail = rest.join("/");
  if (head === "article" && tail) return { kind: "article", slug: decodeURIComponent(tail) };
  if (head === "category" && tail) return { kind: "category", name: decodeURIComponent(tail) };
  if (
    head === "page" &&
    (["about", "contact", "privacy", "terms", "disclosure"] as const).includes(tail as PageKey)
  )
    return { kind: "page", page: tail as PageKey };
  if (head === "admin") return { kind: "admin" };
  return { kind: "home" };
}

const PAGE_TITLES: Record<PageKey, string> = {
  about: "About Us",
  contact: "Contact",
  privacy: "Privacy Policy",
  terms: "Terms of Use",
  disclosure: "Affiliate Disclosure",
};

/* ---------------- shared bits ---------------- */

function AdSlot({
  code,
  enabled,
  label,
  tall,
}: {
  code: string;
  enabled: boolean;
  label: string;
  tall?: boolean;
}) {
  if (!enabled) return null;
  if (code.trim()) {
    return (
      <div
        className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]"
        aria-label={label}
        dangerouslySetInnerHTML={{ __html: code }}
      />
    );
  }
  return (
    <div
      className={`flex flex-col items-center justify-center gap-1 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface-alt)] px-4 text-center ${
        tall ? "min-h-[250px] py-8" : "min-h-[96px] py-5"
      }`}
      aria-label={label}
    >
      <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dim)]">Advertisement</span>
      <span className="text-xs text-[var(--dim)]">Ad slot ready — paste your AdSense code in Admin → Settings</span>
    </div>
  );
}

function BuyButton({
  url,
  tag,
  label = "Buy Now on Amazon",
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
      rel="nofollow sponsored noopener noreferrer"
      className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 py-3 text-base font-bold text-white shadow transition hover:bg-[var(--accent-dark)] ${className}`}
    >
      {label} <span aria-hidden="true">→</span>
    </a>
  );
}

function CoverImage({ article, className, eager }: { article: Article; className?: string; eager?: boolean }) {
  const [broken, setBroken] = useState(false);
  if (!article.coverImageUrl || broken) {
    return (
      <div className={`flex items-center justify-center overflow-hidden bg-[var(--surface-alt)] ${className ?? ""}`} aria-hidden="true">
        <span className="font-display line-clamp-2 px-2 text-center text-base text-[var(--dim)] sm:text-2xl">{article.category}</span>
      </div>
    );
  }
  return (
    <img
      src={article.coverImageUrl}
      alt={article.title}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      onError={() => setBroken(true)}
      className={`object-cover ${className ?? ""}`}
    />
  );
}

function GiftIcon({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <rect x="3" y="8" width="18" height="4" />
      <path d="M5 12v9h14v-9" />
      <path d="M12 8v13" />
      <path d="M12 8c-4 0-5-1.2-5-2.4C7 4.2 8.2 3 9.6 3 11.4 3 12 5 12 8Zm0 0c4 0 5-1.2 5-2.4C17 4.2 15.8 3 14.4 3 12.6 3 12 5 12 8Z" />
    </svg>
  );
}

function ProductImage({ product, className }: { product: Product; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (!product.imageUrl || broken) {
    return (
      <div className={`flex items-center justify-center bg-[var(--surface-alt)] text-[var(--dim)] ${className ?? ""}`} aria-hidden="true">
        <GiftIcon />
      </div>
    );
  }
  return (
    <img
      src={product.imageUrl}
      alt={product.title}
      loading="lazy"
      onError={() => setBroken(true)}
      className={`object-contain ${className ?? ""}`}
    />
  );
}

/**
 * The product box: large photo on top, name, price, one-line note, Buy Now.
 * Products sit together in a grid after the article body, with the photo made
 * big and prominent (the layout the owner approved).
 */
function ProductBox({ product, tag, rank }: { product: Product; tag: string; rank?: number }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-[var(--radius)] border-2 border-[var(--border)] bg-[var(--surface)] shadow-md">
      <div className="relative bg-white">
        <ProductImage product={product} className="aspect-square w-full p-3" />
        <div className="absolute left-3 top-3 flex flex-wrap gap-2">
          {typeof rank === "number" && (
            <span className="rounded-full bg-[var(--gold)] px-2.5 py-1 text-[11px] font-bold text-[#16130f] shadow">Pick #{rank}</span>
          )}
          {product.badge && (
            <span className="rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-bold text-white shadow">{product.badge}</span>
          )}
        </div>
      </div>
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <h3 className="font-display text-xl leading-snug">{product.title}</h3>
        {product.shortNote && <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{product.shortNote}</p>}
        <div className="mt-auto pt-4">
          {product.price ? (
            <p>
              <span className="block text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--dim)]">Price on Amazon</span>
              <span className="text-2xl font-black text-[var(--accent-soft)]">{product.price}</span>
            </p>
          ) : (
            <p className="text-sm font-semibold text-[var(--dim)]">See live price on Amazon</p>
          )}
          <BuyButton url={product.amazonUrl} tag={tag} className="mt-3 w-full" />
        </div>
      </div>
    </div>
  );
}

function ArticleCard({ article, onOpen }: { article: Article; onOpen: (slug: string) => void }) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-sm">
      <button type="button" onClick={() => onOpen(article.slug)} className="block text-left" aria-label={`Read: ${article.title}`}>
        <CoverImage article={article} className="aspect-[16/10] w-full" />
      </button>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em]">
          <span className="text-[var(--gold)]">{article.category}</span>
          <span className="text-[var(--dim)]">· {formatDate(article.createdAt)}</span>
        </div>
        <button type="button" onClick={() => onOpen(article.slug)} className="mt-2 text-left">
          <h3 className="font-display text-xl leading-snug group-hover:underline">{article.title}</h3>
        </button>
        {article.excerpt && <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-[var(--dim)]">{article.excerpt}</p>}
        <div className="mt-auto flex items-center gap-3 pt-4 text-xs text-[var(--dim)]">
          <span>{readTime(article.content)} min read</span>
          {article.productCount > 0 && <span>{article.productCount} pick{article.productCount === 1 ? "" : "s"}</span>}
          <span>{article.views} views</span>
        </div>
      </div>
    </article>
  );
}

function SidebarArticleRow({ article, onOpen }: { article: Article; onOpen: (slug: string) => void }) {
  return (
    <button type="button" onClick={() => onOpen(article.slug)} className="flex w-full items-start gap-3 py-3 text-left">
      <CoverImage article={article} className="h-14 w-14 shrink-0 rounded-lg" />
      <span className="min-w-0">
        <span className="block truncate text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--gold)]">{article.category}</span>
        <span className="mt-0.5 block font-display text-[15px] leading-snug">{article.title}</span>
        <span className="mt-0.5 block text-xs text-[var(--dim)]">{formatDate(article.createdAt)} · {article.views} views</span>
      </span>
    </button>
  );
}

/** Numbered pager (1 2 3 …) with Previous / Next. Renders nothing for a single page. */
function Pagination({
  page,
  totalPages,
  onChange,
  label,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  label: string;
}) {
  if (totalPages <= 1) return null;
  const btnCls =
    "min-w-[44px] rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-bold transition hover:border-[var(--accent)] disabled:opacity-40 disabled:hover:border-[var(--border)]";
  return (
    <nav className="mt-8 flex flex-wrap items-center justify-center gap-2" aria-label={label}>
      <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)} className={btnCls} aria-label="Previous page">
        ← Prev
      </button>
      {pageNumbers(page, totalPages).map((p, i) =>
        p === "ellipsis" ? (
          <span key={`e-${i}`} className="px-1 text-[var(--dim)]" aria-hidden="true">
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            aria-current={p === page ? "page" : undefined}
            aria-label={`Page ${p}`}
            className={
              p === page
                ? "min-w-[44px] rounded-full bg-[var(--accent)] px-3.5 py-2.5 text-sm font-bold text-white"
                : btnCls
            }
          >
            {p}
          </button>
        ),
      )}
      <button type="button" disabled={page >= totalPages} onClick={() => onChange(page + 1)} className={btnCls} aria-label="Next page">
        Next →
      </button>
      <span className="w-full text-center text-xs text-[var(--dim)] sm:w-auto sm:text-left">
        Page {page} of {totalPages}
      </span>
    </nav>
  );
}

/* ---------------- header & footer ---------------- */

function SiteHeader({
  settings,
  isAdmin,
  onHome,
  onAdmin,
  onCategory,
}: {
  settings: Settings;
  isAdmin: boolean;
  onHome: () => void;
  onAdmin: () => void;
  onCategory: (name: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);

  const goCategory = (name: string) => {
    setMenuOpen(false);
    setOpenGroup(null);
    onCategory(name);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <button type="button" onClick={onHome} className="flex min-w-0 items-center gap-3 text-left" aria-label={`${settings.siteName} home`}>
          <img src={logoUrl} alt="" className="h-11 w-11 shrink-0 rounded-full" />
          <span className="min-w-0">
            <span className="font-display block truncate text-[22px] leading-none">{settings.siteName}</span>
            <span className="mt-1 block text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--accent-soft)]">Gift Guides &amp; Amazon Finds</span>
          </span>
        </button>
        <nav className="flex shrink-0 items-center gap-2" aria-label="Main">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold lg:hidden"
          >
            {menuOpen ? "Close" : "Categories"}
          </button>
          <button
            type="button"
            onClick={onHome}
            className={`hidden rounded-full px-4 py-2 text-sm font-semibold sm:block ${!isAdmin ? "bg-[var(--text)] text-[var(--bg)]" : "text-[var(--dim)]"}`}
          >
            Blog
          </button>
          <button
            type="button"
            onClick={onAdmin}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${isAdmin ? "bg-[var(--text)] text-[var(--bg)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
          >
            Admin
          </button>
        </nav>
      </div>

      {/* Desktop category nav with dropdowns */}
      <nav className="mx-auto hidden max-w-6xl items-stretch gap-1 px-4 lg:flex" aria-label="Categories">
        {TAXONOMY.map((g) => (
          <div key={g.name} className="group relative">
            <button
              type="button"
              onClick={() => goCategory(g.name)}
              className="whitespace-nowrap px-3 py-2.5 text-[13px] font-semibold text-[var(--dim)] transition group-hover:text-[var(--text)]"
            >
              {g.name} <span aria-hidden="true" className="text-[10px]">▾</span>
            </button>
            <div className="invisible absolute left-0 top-full z-40 w-64 rounded-b-[var(--radius)] border border-t-0 border-[var(--border)] bg-[var(--surface)] py-2 opacity-0 shadow-xl transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
              {g.subs.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => goCategory(s)}
                  className="block w-full px-4 py-2 text-left text-sm text-[var(--dim)] transition hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
                >
                  {s}
                </button>
              ))}
              <button
                type="button"
                onClick={() => goCategory(g.name)}
                className="block w-full border-t border-[var(--border)] px-4 py-2 text-left text-sm font-bold text-[var(--accent-soft)] transition hover:bg-[var(--surface-alt)]"
              >
                All {g.name} →
              </button>
            </div>
          </div>
        ))}
      </nav>

      {/* Mobile category menu */}
      {menuOpen && (
        <nav className="max-h-[70vh] overflow-y-auto border-t border-[var(--border)] px-4 py-3 lg:hidden" aria-label="Categories mobile">
          {TAXONOMY.map((g) => (
            <div key={g.name} className="border-b border-[var(--border)] last:border-0">
              <button
                type="button"
                onClick={() => setOpenGroup(openGroup === g.name ? null : g.name)}
                aria-expanded={openGroup === g.name}
                className="flex w-full items-center justify-between py-3 text-left text-base font-semibold"
              >
                {g.name}
                <span aria-hidden="true" className="text-[var(--dim)]">{openGroup === g.name ? "▴" : "▾"}</span>
              </button>
              {openGroup === g.name && (
                <div className="flex flex-col pb-3 pl-3">
                  <button type="button" onClick={() => goCategory(g.name)} className="py-2 text-left text-sm font-bold text-[var(--accent-soft)]">
                    All {g.name}
                  </button>
                  {g.subs.map((s) => (
                    <button key={s} type="button" onClick={() => goCategory(s)} className="py-2 text-left text-sm text-[var(--dim)]">
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>
      )}
    </header>
  );
}

function SiteFooter({
  settings,
  onHome,
  onCategory,
  onPage,
}: {
  settings: Settings;
  onHome: () => void;
  onCategory: (name: string) => void;
  onPage: (page: PageKey) => void;
}) {
  const companyLinks: { label: string; page: PageKey }[] = [
    { label: "About Us", page: "about" },
    { label: "Contact", page: "contact" },
    { label: "Privacy Policy", page: "privacy" },
    { label: "Terms of Use", page: "terms" },
    { label: "Affiliate Disclosure", page: "disclosure" },
  ];
  return (
    <footer className="border-t border-[var(--border)] bg-[#100d09]">
      <div className="mx-auto max-w-6xl px-4 py-12">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <button type="button" onClick={onHome} className="flex items-center gap-3 text-left" aria-label={`${settings.siteName} home`}>
              <img src={logoUrl} alt="" className="h-12 w-12 rounded-full" />
              <span className="font-display text-2xl leading-none">{settings.siteName}</span>
            </button>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-[var(--dim)]">{settings.tagline}</p>
            <p className="mt-4 max-w-sm text-xs leading-relaxed text-[var(--dim)]">
              Every guide is researched before it is published, and every product links to its live Amazon listing so you always see the current price.
            </p>
          </div>
          <nav aria-label="Footer categories">
            <h2 className="text-xs font-bold uppercase tracking-[0.24em] text-[var(--accent-soft)]">Categories</h2>
            <ul className="mt-4 flex flex-col gap-2.5">
              {TAXONOMY.map((g) => (
                <li key={g.name}>
                  <button type="button" onClick={() => onCategory(g.name)} className="text-[15px] text-[var(--dim)] transition hover:text-[var(--text)]">
                    {g.name}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Company">
            <h2 className="text-xs font-bold uppercase tracking-[0.24em] text-[var(--accent-soft)]">Company</h2>
            <ul className="mt-4 flex flex-col gap-2.5">
              {companyLinks.map((l) => (
                <li key={l.page}>
                  <button type="button" onClick={() => onPage(l.page)} className="text-[15px] text-[var(--dim)] transition hover:text-[var(--text)]">
                    {l.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="mt-10 border-t border-[var(--border)] pt-6">
          <p className="text-xs leading-relaxed text-[var(--dim)]">{settings.disclosure}</p>
          <p className="mt-3 text-xs text-[var(--dim)]">
            © {new Date().getFullYear()} {settings.siteName}. All rights reserved.{" "}
            <button type="button" onClick={() => onPage("disclosure")} className="font-semibold underline underline-offset-2">
              Read our full affiliate disclosure
            </button>
          </p>
        </div>
      </div>
    </footer>
  );
}

/* ---------------- public views ---------------- */

function HomeView({
  settings,
  onOpen,
  onAdmin,
  onCategory,
}: {
  settings: Settings;
  onOpen: (slug: string) => void;
  onAdmin: () => void;
  onCategory: (name: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [latestPage, setLatestPage] = useState(1);
  const query = useQuery({
    queryKey: ["public-articles", "", search],
    queryFn: () =>
      api.listPublicArticles({
        limit: 500,
        ...(search.trim() ? { search: search.trim() } : {}),
      }),
  });

  // Articles arrive newest-first from the server, so the first entries are
  // always the most recently published — new posts land on top automatically.
  const articles = query.data?.articles ?? [];
  // Featured = ONLY the articles the owner marked featured (newest first),
  // never an automatic fallback pick.
  const featuredArticles = !search ? articles.filter((a) => a.featured).slice(0, HOME_FEATURED_LIMIT) : [];
  const heroFeatured = featuredArticles[0];
  const extraFeatured = featuredArticles.slice(1);
  // Latest = everything not shown in Featured, newest first (all results when searching).
  const featuredIds = new Set(featuredArticles.map((a) => a.id));
  const latestAll = articles.filter((a) => !featuredIds.has(a.id));
  const latestTotalPages = Math.max(1, Math.ceil(latestAll.length / HOME_LATEST_PAGE_SIZE));
  const currentLatestPage = Math.min(latestPage, latestTotalPages);
  const rest = latestAll.slice(
    (currentLatestPage - 1) * HOME_LATEST_PAGE_SIZE,
    currentLatestPage * HOME_LATEST_PAGE_SIZE,
  );

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16">
      {/* Hero — matched to the Celebrations Stuff reference design */}
      <section className="pb-10 pt-12 text-center sm:pt-16">
        <span className="kicker">Curated Celebration Inspiration</span>
        <h1 className="font-display mx-auto mt-6 max-w-3xl text-[42px] leading-[1.05] sm:text-6xl">
          Find a Gift They&rsquo;ll Truly Love &amp; Use
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-[var(--dim)]">{settings.tagline}</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            disabled={!heroFeatured && articles.length === 0}
            onClick={() => (heroFeatured ? onOpen(heroFeatured.slug) : scrollToId("guides"))}
            className="rounded-full bg-[var(--accent)] px-7 py-3.5 text-base font-bold text-white shadow transition hover:bg-[var(--accent-dark)] disabled:opacity-50"
          >
            Explore Featured Guide →
          </button>
          <button
            type="button"
            onClick={() => scrollToId("guides")}
            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-7 py-3.5 text-base font-bold text-[var(--text)] transition hover:border-[var(--dim)]"
          >
            All Gift Guides
          </button>
        </div>
      </section>

      <AdSlot code={settings.headerAdCode} enabled={settings.adsEnabled} label="Header advertisement" />

      {/* Search */}
      <section className="mt-8">
        <label className="sr-only" htmlFor="blog-search">Search articles</label>
        <input
          id="blog-search"
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setLatestPage(1);
          }}
          placeholder="Search gifts, guides, categories…"
          className="w-full rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-3 text-base outline-none focus:border-[var(--accent)]"
        />
      </section>

      {query.isPending && <p className="py-16 text-center text-[var(--dim)]">Loading articles…</p>}
      {query.isError && (
        <div className="py-16 text-center">
          <p className="text-[var(--dim)]">Articles could not be loaded.</p>
          <button type="button" onClick={() => query.refetch()} className="mt-3 rounded-full bg-[var(--text)] px-5 py-2 text-sm font-semibold text-[var(--bg)]">
            Try again
          </button>
        </div>
      )}

      {query.isSuccess && articles.length === 0 && (
        <section className="mx-auto max-w-lg py-16 text-center">
          <span className="inline-block text-[var(--dim)]"><GiftIcon size={52} /></span>
          <h2 className="font-display mt-4 text-3xl">{search ? "No articles match that" : "No articles published yet"}</h2>
          <p className="mt-3 text-[var(--dim)]">
            {search
              ? "Try a different search, or browse the categories below."
              : "This blog is ready — ad slots, sidebar and Buy Now buttons included. Publish the first article from the admin panel and it will appear here."}
          </p>
          {!search && (
            <button type="button" onClick={onAdmin} className="mt-6 rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white">
              Write your first article
            </button>
          )}
        </section>
      )}

      {/* Featured articles — only the ones the owner marked featured (up to 6):
          the newest featured leads as the big hero, the rest follow as cards. */}
      {heroFeatured && (
        <section className="mt-10" aria-label="Featured articles">
          <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--border)] pb-3">
            <h2 className="font-display text-2xl sm:text-3xl">Featured Articles</h2>
            <span className="text-sm text-[var(--dim)]">
              {featuredArticles.length} hand-picked guide{featuredArticles.length === 1 ? "" : "s"}
            </span>
          </div>
          <div className="mt-6 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-sm">
            <div className="grid md:grid-cols-2">
              <button type="button" onClick={() => onOpen(heroFeatured.slug)} className="block" aria-label={`Read featured: ${heroFeatured.title}`}>
                <CoverImage article={heroFeatured} eager className="aspect-[16/10] h-full w-full md:aspect-auto md:min-h-[320px]" />
              </button>
              <div className="flex flex-col justify-center p-6 sm:p-8">
                <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--accent-soft)]">
                  Featured · {heroFeatured.category}
                </span>
                <button type="button" onClick={() => onOpen(heroFeatured.slug)} className="mt-3 text-left">
                  <h3 className="font-display text-3xl leading-tight sm:text-4xl">{heroFeatured.title}</h3>
                </button>
                {heroFeatured.excerpt && <p className="mt-3 leading-relaxed text-[var(--dim)]">{heroFeatured.excerpt}</p>}
                <div className="mt-4 flex items-center gap-3 text-xs text-[var(--dim)]">
                  <span>{formatDate(heroFeatured.createdAt)}</span>
                  <span>· {readTime(heroFeatured.content)} min read</span>
                  {heroFeatured.productCount > 0 && <span>· {heroFeatured.productCount} picks inside</span>}
                </div>
                <button
                  type="button"
                  onClick={() => onOpen(heroFeatured.slug)}
                  className="mt-6 w-fit rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white transition hover:bg-[var(--accent-dark)]"
                >
                  Read the picks →
                </button>
              </div>
            </div>
          </div>
          {extraFeatured.length > 0 && (
            <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {extraFeatured.map((a) => (
                <ArticleCard key={a.id} article={a} onOpen={onOpen} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Browse by category */}
      {!search && (
        <section className="mt-14" aria-label="Browse by category">
          <div className="flex items-end justify-between gap-4 border-b border-[var(--border)] pb-3">
            <h2 className="font-display text-2xl sm:text-3xl">Browse by Category</h2>
            <span className="hidden text-sm text-[var(--dim)] sm:block">7 categories · 47 topics</span>
          </div>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {TAXONOMY.map((g) => (
              <section key={g.name} className="flex flex-col rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
                <button type="button" onClick={() => onCategory(g.name)} className="text-left">
                  <h3 className="font-display text-[22px] leading-snug hover:underline">{g.name}</h3>
                </button>
                <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{g.blurb}</p>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {g.subs.slice(0, 4).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => onCategory(s)}
                      className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--dim)] transition hover:border-[var(--accent)] hover:text-[var(--text)]"
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onCategory(g.name)}
                  className="mt-auto pt-4 text-left text-sm font-bold text-[var(--accent-soft)]"
                >
                  View all {g.name} →
                </button>
              </section>
            ))}
            <section className="flex flex-col justify-center rounded-[var(--radius)] bg-[var(--accent)] p-5 text-white">
              <h3 className="font-display text-[22px] leading-snug">Not sure where to start?</h3>
              <p className="mt-2 text-sm leading-relaxed text-white/85">
                Trending Finds rounds up the Amazon products everyone is buying right now — checked by our editors before they make the list.
              </p>
              <button
                type="button"
                onClick={() => onCategory("Trending Finds")}
                className="mt-4 w-fit rounded-full bg-white px-5 py-2.5 text-sm font-bold text-[var(--accent-dark)]"
              >
                See Trending Finds →
              </button>
            </section>
          </div>
        </section>
      )}

      {/* Latest articles — newest published first, paginated */}
      {rest.length > 0 && (
        <section className="mt-12" id="guides">
          <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--border)] pb-3">
            <h2 className="font-display text-2xl sm:text-3xl">
              {search ? "Search results" : "Latest Articles"}
            </h2>
            <span className="text-sm text-[var(--dim)]">
              {latestAll.length} article{latestAll.length === 1 ? "" : "s"} · newest first
            </span>
          </div>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {rest.map((a) => (
              <ArticleCard key={a.id} article={a} onOpen={onOpen} />
            ))}
          </div>
          <Pagination
            page={currentLatestPage}
            totalPages={latestTotalPages}
            onChange={(p) => {
              setLatestPage(p);
              scrollToId("guides");
            }}
            label="Latest articles pages"
          />
        </section>
      )}

      <div className="mt-12">
        <AdSlot code={settings.footerAdCode} enabled={settings.adsEnabled} label="Footer advertisement" />
      </div>
    </main>
  );
}

function CategoryView({
  name,
  settings,
  onOpen,
  onCategory,
  onHome,
}: {
  name: string;
  settings: Settings;
  onOpen: (slug: string) => void;
  onCategory: (name: string) => void;
  onHome: () => void;
}) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["public-articles", "all-for-category"],
    queryFn: () => api.listPublicArticles({ limit: 500 }),
  });
  const group = taxonomyGroup(name);
  const parent = parentGroupOf(name);
  const chipGroup = group ?? parent;
  const set = useMemo(() => categorySetFor(name), [name]);
  // Newest first (server order), 20 per page with a numbered pager.
  const articles = (query.data?.articles ?? []).filter((a) => set.has(a.category.trim().toLowerCase()));
  const isMain = Boolean(group);
  const totalPages = Math.max(1, Math.ceil(articles.length / CATEGORY_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedArticles = articles.slice((currentPage - 1) * CATEGORY_PAGE_SIZE, currentPage * CATEGORY_PAGE_SIZE);
  const rangeStart = articles.length === 0 ? 0 : (currentPage - 1) * CATEGORY_PAGE_SIZE + 1;
  const rangeEnd = Math.min(articles.length, currentPage * CATEGORY_PAGE_SIZE);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16">
      <section className="pb-8 pt-10 text-center">
        {parent && !isMain && (
          <button type="button" onClick={() => onCategory(parent.name)} className="kicker">
            {parent.name}
          </button>
        )}
        {isMain && <span className="kicker">Category</span>}
        <h1 className="font-display mx-auto mt-5 max-w-2xl text-4xl leading-tight sm:text-5xl">{name}</h1>
        {group && <p className="mx-auto mt-4 max-w-2xl leading-relaxed text-[var(--dim)]">{group.blurb}</p>}
        {!group && parent && <p className="mx-auto mt-4 max-w-2xl leading-relaxed text-[var(--dim)]">{parent.blurb}</p>}
      </section>

      {chipGroup && (
        <section className="flex flex-wrap justify-center gap-2" aria-label="Subcategories">
          <button
            type="button"
            onClick={() => onCategory(chipGroup.name)}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${name === chipGroup.name ? "bg-[var(--accent)] text-white" : "border border-[var(--border)] bg-[var(--surface)]"}`}
          >
            All {chipGroup.name}
          </button>
          {chipGroup.subs.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onCategory(s)}
              className={`rounded-full px-4 py-2 text-sm font-semibold ${name === s ? "bg-[var(--accent)] text-white" : "border border-[var(--border)] bg-[var(--surface)]"}`}
            >
              {s}
            </button>
          ))}
        </section>
      )}

      <div className="mt-8">
        <AdSlot code={settings.headerAdCode} enabled={settings.adsEnabled} label="Category advertisement" />
      </div>

      {query.isPending && <p className="py-16 text-center text-[var(--dim)]">Loading articles…</p>}
      {query.isError && (
        <div className="py-16 text-center">
          <p className="text-[var(--dim)]">Articles could not be loaded.</p>
          <button type="button" onClick={() => query.refetch()} className="mt-3 rounded-full bg-[var(--text)] px-5 py-2 text-sm font-semibold text-[var(--bg)]">
            Try again
          </button>
        </div>
      )}

      {query.isSuccess && articles.length === 0 && (
        <section className="mx-auto max-w-lg py-14 text-center">
          <span className="inline-block text-[var(--dim)]"><GiftIcon size={52} /></span>
          <h2 className="font-display mt-4 text-3xl">No guides here yet</h2>
          <p className="mt-3 text-[var(--dim)]">
            We have not published a {name} guide yet — new picks are added regularly. Browse the latest articles on the homepage in the meantime.
          </p>
          <button type="button" onClick={onHome} className="mt-6 rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white">
            Browse all articles
          </button>
        </section>
      )}

      {articles.length > 0 && (
        <section className="mt-8" id="category-guides">
          <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--border)] pb-3">
            <h2 className="font-display text-2xl">
              {articles.length} guide{articles.length === 1 ? "" : "s"} in {name}
            </h2>
            <span className="text-sm text-[var(--dim)]">
              Showing {rangeStart}–{rangeEnd} of {articles.length} · {CATEGORY_PAGE_SIZE} per page · newest first
            </span>
          </div>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {pagedArticles.map((a) => (
              <ArticleCard key={a.id} article={a} onOpen={onOpen} />
            ))}
          </div>
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            onChange={(p) => {
              setPage(p);
              scrollToId("category-guides");
            }}
            label={`${name} pages`}
          />
        </section>
      )}
    </main>
  );
}

function ArticleView({
  slug,
  settings,
  popular,
  onOpen,
  onHome,
  onCategory,
  onPage,
}: {
  slug: string;
  settings: Settings;
  popular: Article[];
  onOpen: (slug: string) => void;
  onHome: () => void;
  onCategory: (name: string) => void;
  onPage: (page: PageKey) => void;
}) {
  const query = useQuery({
    queryKey: ["article", slug],
    queryFn: () => api.getArticle({ slug }),
  });
  const article = query.data?.article ?? null;
  const products = query.data?.products ?? [];
  const related = query.data?.related ?? [];

  useEffect(() => {
    if (!article) return;
    const base = `${window.location.origin}${window.location.pathname}`;
    const url = `${base}#/article/${article.slug}`;
    setDocumentMeta({
      title: article.title,
      description: article.excerpt || `Read ${article.title} on Celebrations Stuff.`,
      canonical: url,
      ogType: "article",
      ogImage: article.coverImageUrl || undefined,
      publishedTime: article.createdAt,
      section: article.category,
    });
    setJsonLd(
      "article",
      articleJsonLd({
        title: article.title,
        description: article.excerpt || article.title,
        url,
        image: article.coverImageUrl || undefined,
        datePublished: article.createdAt,
        dateModified: article.updatedAt,
        category: article.category,
      }),
    );
    setJsonLd(
      "breadcrumbs",
      breadcrumbJsonLd([
        { name: "Home", url: `${base}#/` },
        { name: article.category, url: `${base}#/category/${encodeURIComponent(article.category)}` },
        { name: article.title, url },
      ]),
    );
    return () => {
      clearJsonLd("article");
      clearJsonLd("breadcrumbs");
    };
  }, [article]);

  if (query.isPending) return <main className="mx-auto max-w-6xl px-4 py-20 text-center text-[var(--dim)]">Loading article…</main>;
  if (!article) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-20 text-center">
        <h1 className="font-display text-3xl">Article not found</h1>
        <p className="mt-3 text-[var(--dim)]">It may be a draft or has been removed.</p>
        <button type="button" onClick={onHome} className="mt-6 rounded-full bg-[var(--text)] px-6 py-3 text-sm font-bold text-[var(--bg)]">
          ← Back to blog
        </button>
      </main>
    );
  }

  const tags = article.tags.split(",").map((t) => t.trim()).filter(Boolean);
  const inTaxonomy = ALL_CATEGORY_NAMES.includes(article.category);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6">
      <button type="button" onClick={onHome} className="text-sm font-semibold text-[var(--dim)]">
        ← All articles
      </button>

      <div className="mt-4 grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Main column */}
        <article className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em]">
            {inTaxonomy ? (
              <button type="button" onClick={() => onCategory(article.category)} className="text-[var(--gold)] underline-offset-2 hover:underline">
                {article.category}
              </button>
            ) : (
              <span className="text-[var(--gold)]">{article.category}</span>
            )}
            <span className="text-[var(--dim)]">
              · {formatDate(article.createdAt)} · {readTime(article.content)} min read · {article.views} views
            </span>
          </div>
          <h1 className="font-display mt-3 text-4xl leading-[1.12] sm:text-[44px]">{article.title}</h1>
          {article.excerpt && <p className="mt-4 text-lg leading-relaxed text-[var(--dim)]">{article.excerpt}</p>}

          <p className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-xs leading-relaxed text-[var(--dim)]">
            {settings.disclosure}{" "}
            <button type="button" onClick={() => onPage("disclosure")} className="font-semibold text-[var(--text)] underline underline-offset-2">
              Full disclosure
            </button>
          </p>

          <CoverImage article={article} eager className="mt-6 aspect-[16/9] w-full rounded-[var(--radius)] border border-[var(--border)]" />

          <div className="mt-5">
            <AdSlot code={settings.headerAdCode} enabled={settings.adsEnabled} label="Article top advertisement" />
          </div>

          {/* Article body */}
          <div className="article-body mt-7 text-[17px]">{renderContent(article.content)}</div>

          {products.length > 0 && (
            <div className="my-8">
              <AdSlot code={settings.inArticleAdCode} enabled={settings.adsEnabled} label="In-article advertisement" />
            </div>
          )}

          {/* Products: boxes with big photos, after the article text */}
          {products.length > 0 && (
            <section aria-label="Products in this article" className="mt-8">
              <h2 className="font-display border-b-2 border-[var(--text)] pb-3 text-2xl">
                Products in this article ({products.length})
              </h2>
              <div className="mt-6 grid gap-5 sm:grid-cols-2">
                {products.map((p, i) => (
                  <ProductBox key={p.id} product={p} tag={settings.amazonTag} rank={i + 1} />
                ))}
              </div>
              <p className="mt-5 text-xs leading-relaxed text-[var(--dim)]">{settings.disclosure}</p>
            </section>
          )}

          {tags.length > 0 && (
            <div className="mt-10 flex flex-wrap gap-2">
              {tags.map((t) => (
                <span key={t} className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--dim)]">
                  #{t}
                </span>
              ))}
            </div>
          )}
        </article>

        {/* Right sidebar */}
        <aside className="min-w-0 lg:sticky lg:top-32 lg:self-start">
          <div className="flex flex-col gap-6">
            <AdSlot code={settings.sidebarAdCode} enabled={settings.adsEnabled} label="Sidebar advertisement" tall />

            <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2">
              <h2 className="font-display border-b border-[var(--border)] py-3 text-lg">Popular posts</h2>
              <div className="divide-y divide-[var(--border)]">
                {popular.length === 0 && <p className="py-4 text-sm text-[var(--dim)]">No posts yet.</p>}
                {popular.map((a) => (
                  <SidebarArticleRow key={a.id} article={a} onOpen={onOpen} />
                ))}
              </div>
            </section>

            {related.length > 0 && (
              <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2">
                <h2 className="font-display border-b border-[var(--border)] py-3 text-lg">Related articles</h2>
                <div className="divide-y divide-[var(--border)]">
                  {related.map((a) => (
                    <SidebarArticleRow key={a.id} article={a} onOpen={onOpen} />
                  ))}
                </div>
              </section>
            )}

            <section className="rounded-[var(--radius)] bg-[var(--accent)] px-5 py-6 text-white">
              <h2 className="font-display text-xl">Why trust these picks?</h2>
              <p className="mt-2 text-sm leading-relaxed text-white/85">
                Short, honest write-ups — what a product does, who it suits, and the live Amazon price. No fluff, no 3,000-word padding.
              </p>
            </section>

            <AdSlot code={settings.sidebarAdCode} enabled={settings.adsEnabled} label="Sidebar advertisement 2" tall />
          </div>
        </aside>
      </div>

      <div className="mt-12">
        <AdSlot code={settings.footerAdCode} enabled={settings.adsEnabled} label="Footer advertisement" />
      </div>
    </main>
  );
}

/* ---------------- static pages ---------------- */

const PAGE_COPY: Record<Exclude<PageKey, "contact">, { title: string; intro: string; sections: { heading: string; body: string[] }[] }> = {
  about: {
    title: "About Us",
    intro: "Celebrations Stuff is a gift-guide and product-discovery blog. We help you find a gift they will truly love and use — and the everyday finds that make home, style and celebrations better.",
    sections: [
      {
        heading: "What we do",
        body: [
          "We publish researched gift guides and product roundups across fashion, beauty, home, lifestyle, gifts, tech and trending finds. Every guide is built around a real occasion or a real person — a birthday, a wedding, a new home, a holiday table — not around whatever happens to be on sale.",
          "Each product in a guide links to its live Amazon listing, so the price and availability you see are always current. We keep write-ups short and honest: what the product is, who it suits, and anything worth knowing before you buy.",
        ],
      },
      {
        heading: "How we pick",
        body: [
          "Picks are chosen for usefulness, quality signals and value for money. If something is popular but poor quality, it does not make the list. If a lesser-known product is genuinely better, it does.",
          "Celebrations Stuff is reader-supported: when you buy through a link on this site, we may earn an Amazon commission at no extra cost to you. That is how the site stays free to read. Our full affiliate disclosure explains exactly how this works.",
        ],
      },
    ],
  },
  privacy: {
    title: "Privacy Policy",
    intro: "This policy explains what information Celebrations Stuff collects when you read the site or contact us, and how that information is used.",
    sections: [
      {
        heading: "Information we collect",
        body: [
          "Reading the site: we do not require accounts or sign-ups. Basic, anonymous usage information (such as which articles are viewed) may be recorded to understand what readers find useful.",
          "Contact form: if you send us a message, we store your name, email address and message so we can read it and reply. We do not sell this information.",
          "Advertising: this site displays Google AdSense advertising. Google and its partners may use cookies to serve ads based on your prior visits to this and other websites. You can opt out of personalized advertising through Google's Ads Settings.",
        ],
      },
      {
        heading: "Affiliate links",
        body: [
          "Product links on this site go to Amazon. When you click one, Amazon may set cookies to attribute a purchase to this site so we can earn a commission. Amazon's own privacy policy governs data collected on amazon.com.",
        ],
      },
      {
        heading: "Your choices",
        body: [
          "You can ask us to delete a message you sent through the contact form at any time by sending a follow-up message asking for its removal. You can also control or clear cookies in your browser settings.",
        ],
      },
    ],
  },
  terms: {
    title: "Terms of Use",
    intro: "By reading and using Celebrations Stuff, you agree to the following terms.",
    sections: [
      {
        heading: "Content",
        body: [
          "Articles on this site are product guides and opinions published for general information. We work to keep them accurate, but product details, prices and availability on Amazon change without notice — the Amazon listing is always the final source of truth at checkout.",
          "Nothing on this site is professional advice (medical, financial or otherwise). For health, beauty or safety decisions, consult a qualified professional.",
        ],
      },
      {
        heading: "Affiliate relationships",
        body: [
          "Celebrations Stuff participates in the Amazon Associates Program. Links marked as product or Buy Now links are affiliate links, and we may earn a commission on qualifying purchases at no additional cost to you. See our Affiliate Disclosure page for details.",
        ],
      },
      {
        heading: "Intellectual property",
        body: [
          "The text, layout and branding of this site belong to Celebrations Stuff unless credited otherwise. Product names, images and trademarks belong to their respective owners and brands. You may share links to our articles freely; republication of full articles requires permission.",
        ],
      },
    ],
  },
  disclosure: {
    title: "Affiliate Disclosure",
    intro: "Transparency matters to us. This page explains exactly how Celebrations Stuff earns money, so you can judge our recommendations with full information.",
    sections: [
      {
        heading: "Amazon Associates Program",
        body: [
          "Celebrations Stuff is a participant in the Amazon Services LLC Associates Program, an affiliate advertising program designed to provide a means for sites to earn advertising fees by advertising and linking to Amazon.com.",
          "As an Amazon Associate, this site earns from qualifying purchases. When you click a product or Buy Now link on this site and make a purchase on Amazon, we may receive a small commission — at no additional cost to you. The price you pay is exactly the same as if you had gone to Amazon directly.",
        ],
      },
      {
        heading: "How this affects our picks",
        body: [
          "Commissions never decide what makes a guide. Products are chosen because they fit the guide and offer good value; a product that pays more does not rank higher, and poor products are excluded no matter what they pay.",
          "Prices and availability shown in articles are accurate as of the date and time indicated and are subject to change. Always check the live Amazon listing before purchasing.",
        ],
      },
      {
        heading: "Advertising",
        body: [
          "This site also displays advertising served by Google AdSense. Advertisers do not influence which products our guides recommend.",
        ],
      },
    ],
  },
};

function ContactView() {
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

  return (
    <div>
      <p className="leading-relaxed text-[var(--dim)]">
        Questions about a guide, a product we listed, or a suggestion for something we should cover? Send a message below — it lands directly in the Celebrations Stuff inbox.
      </p>
      {send.isSuccess ? (
        <div className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="font-display text-2xl">Message sent</h2>
          <p className="mt-2 text-[var(--dim)]">Thank you — your message is in our inbox and we will get back to you at the email address you provided.</p>
          <button type="button" onClick={() => send.reset()} className="mt-4 rounded-full border border-[var(--border)] px-5 py-2.5 text-sm font-bold">
            Send another message
          </button>
        </div>
      ) : (
        <form
          className="mt-6 flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (form.name.trim() && form.message.trim()) send.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="c-name">Your name *</label>
              <input id="c-name" className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" required />
            </div>
            <div>
              <label className={labelCls} htmlFor="c-email">Email (for our reply)</label>
              <input id="c-email" className={inputCls} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" />
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="c-message">Message *</label>
            <textarea id="c-message" className={inputCls} rows={6} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="How can we help?" required maxLength={2000} />
          </div>
          <button
            type="submit"
            disabled={!form.name.trim() || !form.message.trim() || send.isPending}
            className="w-fit rounded-full bg-[var(--accent)] px-7 py-3 text-sm font-bold text-white transition hover:bg-[var(--accent-dark)] disabled:opacity-50"
          >
            {send.isPending ? "Sending…" : "Send message"}
          </button>
          {send.isError && <p className="text-sm text-[#ff8a75]">Could not send your message. Please try again.</p>}
        </form>
      )}
    </div>
  );
}

function StaticPageView({ page }: { page: PageKey }) {
  if (page === "contact") {
    return (
      <main className="mx-auto max-w-3xl px-4 pb-16">
        <section className="pb-8 pt-10 text-center">
          <span className="kicker">Company</span>
          <h1 className="font-display mt-5 text-4xl leading-tight sm:text-5xl">Contact</h1>
        </section>
        <ContactView />
      </main>
    );
  }
  const copy = PAGE_COPY[page];
  return (
    <main className="mx-auto max-w-3xl px-4 pb-16">
      <section className="pb-8 pt-10 text-center">
        <span className="kicker">Company</span>
        <h1 className="font-display mt-5 text-4xl leading-tight sm:text-5xl">{copy.title}</h1>
        <p className="mx-auto mt-4 max-w-2xl leading-relaxed text-[var(--dim)]">{copy.intro}</p>
      </section>
      <div className="flex flex-col gap-8">
        {copy.sections.map((s) => (
          <section key={s.heading}>
            <h2 className="font-display border-b border-[var(--border)] pb-2 text-2xl">{s.heading}</h2>
            {s.body.map((p, i) => (
              <p key={i} className="mt-3 leading-relaxed text-[var(--dim)]">{p}</p>
            ))}
          </section>
        ))}
      </div>
    </main>
  );
}

/* ---------------- admin ---------------- */

const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
const labelCls = "block text-xs font-bold uppercase tracking-[0.12em] text-[var(--dim)]";

function ProductEditor({
  articleId,
  products,
  tag,
}: {
  articleId: number;
  products: Product[];
  tag: string;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ title: "", imageUrl: "", price: "", shortNote: "", amazonUrl: "", badge: "" });
  const [editing, setEditing] = useState<Product | null>(null);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["edit-article", articleId] });
    queryClient.invalidateQueries({ queryKey: ["admin-articles"] });
    queryClient.invalidateQueries({ queryKey: ["public-articles"] });
  };

  const save = useMutation({
    mutationFn: async () =>
      await api.saveProduct({
        ...(editing ? { id: editing.id } : {}),
        articleId,
        title: form.title.trim(),
        imageUrl: form.imageUrl.trim(),
        price: form.price.trim(),
        shortNote: form.shortNote.trim(),
        amazonUrl: form.amazonUrl.trim(),
        badge: form.badge.trim(),
        sortOrder: editing ? editing.sortOrder : products.length,
      }),
    onSuccess: () => {
      setForm({ title: "", imageUrl: "", price: "", shortNote: "", amazonUrl: "", badge: "" });
      setEditing(null);
      invalidate();
    },
  });

  const remove = useMutation({
    mutationFn: async (id: number) => await api.deleteProduct({ id }),
    onSuccess: invalidate,
  });

  const previewUrl = form.amazonUrl.trim() ? withTag(form.amazonUrl.trim(), tag) : "";

  return (
    <section className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <h3 className="font-display text-xl">Products in this article ({products.length})</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Keep each note to 1–2 short lines. Your Amazon tag <strong>{tag}</strong> is added to every Buy Now link automatically.
      </p>

      {products.length > 0 && (
        <ul className="mt-4 divide-y divide-[var(--border)]">
          {products.map((p, i) => (
            <li key={p.id} className="flex items-center gap-3 py-3">
              <ProductImage product={p} className="h-12 w-12 shrink-0 rounded-lg" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {i + 1}. {p.title}
                </span>
                <span className="block truncate text-xs text-[var(--dim)]">
                  {p.price || "No price"} · {p.amazonUrl ? "Amazon link set" : "No Amazon link yet"}
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setEditing(p);
                  setForm({ title: p.title, imageUrl: p.imageUrl, price: p.price, shortNote: p.shortNote, amazonUrl: p.amazonUrl, badge: p.badge });
                }}
                className="rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => remove.mutate(p.id)}
                disabled={remove.isPending}
                className="rounded-full border border-red-400/50 px-3.5 py-2 text-xs font-bold text-[#ff8a75]"
                aria-label={`Delete product ${p.title}`}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 rounded-xl bg-[var(--surface-alt)] p-4">
        <h4 className="text-sm font-bold">{editing ? `Editing: ${editing.title}` : "Add a product"}</h4>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="p-title">Product name *</label>
            <input id="p-title" className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Ninja Air Fryer XL 5.5 Qt" />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="p-url">Amazon product link *</label>
            <input id="p-url" className={inputCls} value={form.amazonUrl} onChange={(e) => setForm({ ...form, amazonUrl: e.target.value })} placeholder="https://www.amazon.com/dp/…" inputMode="url" />
            {previewUrl && <p className="mt-1 break-all text-xs text-[var(--dim)]">Buyers will open: {previewUrl}</p>}
          </div>
          <div>
            <label className={labelCls} htmlFor="p-price">Price (short)</label>
            <input id="p-price" className={inputCls} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="$49.99" />
          </div>
          <div>
            <label className={labelCls} htmlFor="p-badge">Badge (optional)</label>
            <input id="p-badge" className={inputCls} value={form.badge} onChange={(e) => setForm({ ...form, badge: e.target.value })} placeholder="Best Seller / Best Value" />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="p-img">Product image URL (optional)</label>
            <input id="p-img" className={inputCls} value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} placeholder="Paste the Amazon product image URL" inputMode="url" />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="p-note">Short note — 1–2 lines only</label>
            <input id="p-note" className={inputCls} value={form.shortNote} onChange={(e) => setForm({ ...form, shortNote: e.target.value })} placeholder="e.g. Crisps fast, easy to clean, great for 2–4 people." maxLength={280} />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!form.title.trim() || save.isPending}
            onClick={() => save.mutate()}
            className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50"
          >
            {save.isPending ? "Saving…" : editing ? "Save product" : "Add product"}
          </button>
          {editing && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setForm({ title: "", imageUrl: "", price: "", shortNote: "", amazonUrl: "", badge: "" });
              }}
              className="rounded-full border border-[var(--border)] px-5 py-2.5 text-sm font-bold"
            >
              Cancel edit
            </button>
          )}
        </div>
        {save.isError && <p className="mt-2 text-sm text-[#ff8a75]">Could not save the product. Try again.</p>}
      </div>
    </section>
  );
}

function ArticleEditor({
  articleId,
  tag,
  onSaved,
  onPreview,
}: {
  articleId: number | null;
  tag: string;
  onSaved: (id: number) => void;
  onPreview: (slug: string) => void;
}) {
  const queryClient = useQueryClient();
  const editQuery = useQuery({
    queryKey: ["edit-article", articleId],
    queryFn: () => api.getArticleForEdit({ id: articleId ?? 0 }),
    enabled: articleId !== null,
  });

  const [form, setForm] = useState({ title: "", excerpt: "", content: "", coverImageUrl: "", category: "Gifts & Occasions", tags: "", featured: false });
  const [loadedFor, setLoadedFor] = useState<number | null>(null);
  const [savedSlug, setSavedSlug] = useState<string>("");

  useEffect(() => {
    if (articleId === null) {
      if (loadedFor !== -1) {
        setForm({ title: "", excerpt: "", content: "", coverImageUrl: "", category: "Gifts & Occasions", tags: "", featured: false });
        setLoadedFor(-1);
        setSavedSlug("");
      }
      return;
    }
    const data = editQuery.data;
    if (data?.article && loadedFor !== articleId) {
      const a = data.article;
      setForm({
        title: a.title,
        excerpt: a.excerpt,
        content: a.content,
        coverImageUrl: a.coverImageUrl,
        category: a.category,
        tags: a.tags,
        featured: a.featured,
      });
      setSavedSlug(a.slug);
      setLoadedFor(articleId);
    }
  }, [articleId, editQuery.data, loadedFor]);

  const save = useMutation({
    mutationFn: async (status: "draft" | "published") =>
      await api.saveArticle({
        ...(articleId ? { id: articleId } : {}),
        title: form.title.trim(),
        excerpt: form.excerpt.trim(),
        content: form.content,
        coverImageUrl: form.coverImageUrl.trim(),
        category: form.category.trim() || "General",
        tags: form.tags.trim(),
        status,
        featured: form.featured,
      }),
    onSuccess: (res) => {
      setSavedSlug(res.slug);
      queryClient.invalidateQueries({ queryKey: ["admin-articles"] });
      queryClient.invalidateQueries({ queryKey: ["public-articles"] });
      onSaved(res.id);
    },
  });

  const products = editQuery.data?.products ?? [];
  const currentId = articleId;
  const categoryIsCustom = !ALL_CATEGORY_NAMES.includes(form.category) && form.category !== "General";

  return (
    <div>
      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
        <h3 className="font-display text-xl">{articleId ? "Edit article" : "New article"}</h3>
        <div className="mt-4 grid gap-4">
          <div>
            <label className={labelCls} htmlFor="a-title">Title *</label>
            <input id="a-title" className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. 12 Birthday Gifts for Her That Feel Personal" />
          </div>
          <div>
            <label className={labelCls} htmlFor="a-excerpt">Short intro / excerpt</label>
            <textarea id="a-excerpt" className={inputCls} rows={2} value={form.excerpt} onChange={(e) => setForm({ ...form, excerpt: e.target.value })} placeholder="One or two lines shown on the homepage and under the title." maxLength={400} />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className={labelCls} htmlFor="a-category">Category</label>
              <select id="a-category" className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {categoryIsCustom && <option value={form.category}>{form.category} (existing)</option>}
                <option value="General">General</option>
                {TAXONOMY.map((g) => (
                  <optgroup key={g.name} label={g.name}>
                    <option value={g.name}>{g.name} — all topics</option>
                    {g.subs.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="a-tags">Tags (comma separated)</label>
              <input id="a-tags" className={inputCls} value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="gift guide, under $25" />
            </div>
            <div>
              <label className={labelCls} htmlFor="a-cover">Cover image URL</label>
              <input id="a-cover" className={inputCls} value={form.coverImageUrl} onChange={(e) => setForm({ ...form, coverImageUrl: e.target.value })} placeholder="https://…" inputMode="url" />
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="a-content">Article body</label>
            <textarea
              id="a-content"
              className={`${inputCls} leading-relaxed`}
              rows={14}
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              placeholder={"Write the article here. Blank line = new paragraph.\n\n## Heading\n### Smaller heading\n- bullet point\n- another point\n\nTip: keep product details short in the product boxes below — the article body is for the story, comparisons and buying advice."}
            />
            <p className="mt-1 text-xs text-[var(--dim)]">Formatting: blank line = new paragraph · “## ” = heading · “- ” lines = bullet list.</p>
          </div>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-semibold">
            <input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} className="h-5 w-5 accent-[var(--accent)]" />
            Feature this article (shown in the homepage Featured section — you can feature several articles; the newest 6 appear, newest first)
          </label>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!form.title.trim() || save.isPending}
            onClick={() => save.mutate("published")}
            className="rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {save.isPending ? "Saving…" : "Publish article"}
          </button>
          <button
            type="button"
            disabled={!form.title.trim() || save.isPending}
            onClick={() => save.mutate("draft")}
            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-6 py-3 text-sm font-bold disabled:opacity-50"
          >
            Save draft
          </button>
          {savedSlug && (
            <button type="button" onClick={() => onPreview(savedSlug)} className="rounded-full bg-[var(--text)] px-6 py-3 text-sm font-bold text-[var(--bg)]">
              View live article →
            </button>
          )}
        </div>
        {save.isError && <p className="mt-2 text-sm text-[#ff8a75]">Could not save. Check the title and try again.</p>}
        {save.isSuccess && <p className="mt-2 text-sm font-semibold text-[var(--gold)]">Saved — now add products below, or publish more articles.</p>}
      </section>

      {currentId !== null ? (
        <ProductEditor articleId={currentId} products={products} tag={tag} />
      ) : (
        <p className="mt-6 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface-alt)] px-4 py-5 text-center text-sm text-[var(--dim)]">
          Save this article first — then you can attach Amazon products with Buy Now buttons to it.
        </p>
      )}
    </div>
  );
}

function SettingsEditor({ settings }: { settings: Settings }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(settings);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!loaded) {
      setForm(settings);
      setLoaded(true);
    }
  }, [settings, loaded]);

  const save = useMutation({
    mutationFn: async () => await api.updateSettings({ ...form, siteName: form.siteName.trim() || "Celebrations Stuff" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["settings"] }),
  });

  return (
    <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <h3 className="font-display text-xl">Site settings, affiliate tag &amp; ads</h3>
      <div className="mt-4 grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="s-name">Site name</label>
            <input id="s-name" className={inputCls} value={form.siteName} onChange={(e) => setForm({ ...form, siteName: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="s-tag">Amazon Associates tag</label>
            <input id="s-tag" className={inputCls} value={form.amazonTag} onChange={(e) => setForm({ ...form, amazonTag: e.target.value })} />
            <p className="mt-1 text-xs text-[var(--dim)]">Auto-added to every amazon.com Buy Now link that doesn't already carry a tag.</p>
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor="s-tagline">Tagline</label>
          <input id="s-tagline" className={inputCls} value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} />
        </div>

        <div className="rounded-xl bg-[var(--surface-alt)] p-4">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-bold">
            <input type="checkbox" checked={form.adsEnabled} onChange={(e) => setForm({ ...form, adsEnabled: e.target.checked })} className="h-5 w-5 accent-[var(--accent)]" />
            Show Google Ads slots
          </label>
          <p className="text-sm text-[var(--dim)]">
            Paste the AdSense ad-unit code (the full &lt;ins …&gt; snippet for each slot) from your Google AdSense account. Until then, each slot shows a labelled placeholder so the layout stays ad-ready.
          </p>
          <div className="mt-3 grid gap-3">
            <div>
              <label className={labelCls} htmlFor="s-ad-header">Header / top-of-article ad code</label>
              <textarea id="s-ad-header" className={inputCls} rows={3} value={form.headerAdCode} onChange={(e) => setForm({ ...form, headerAdCode: e.target.value })} placeholder="<ins class=&quot;adsbygoogle&quot; …>" />
            </div>
            <div>
              <label className={labelCls} htmlFor="s-ad-sidebar">Sidebar ad code (right side of article page)</label>
              <textarea id="s-ad-sidebar" className={inputCls} rows={3} value={form.sidebarAdCode} onChange={(e) => setForm({ ...form, sidebarAdCode: e.target.value })} placeholder="<ins class=&quot;adsbygoogle&quot; …>" />
            </div>
            <div>
              <label className={labelCls} htmlFor="s-ad-inarticle">In-article ad code (middle of the article)</label>
              <textarea id="s-ad-inarticle" className={inputCls} rows={3} value={form.inArticleAdCode} onChange={(e) => setForm({ ...form, inArticleAdCode: e.target.value })} placeholder="<ins class=&quot;adsbygoogle&quot; …>" />
            </div>
            <div>
              <label className={labelCls} htmlFor="s-ad-footer">Footer ad code</label>
              <textarea id="s-ad-footer" className={inputCls} rows={3} value={form.footerAdCode} onChange={(e) => setForm({ ...form, footerAdCode: e.target.value })} placeholder="<ins class=&quot;adsbygoogle&quot; …>" />
            </div>
          </div>
        </div>

        <div>
          <label className={labelCls} htmlFor="s-disclosure">Affiliate disclosure (shown on articles &amp; footer)</label>
          <textarea id="s-disclosure" className={inputCls} rows={2} value={form.disclosure} onChange={(e) => setForm({ ...form, disclosure: e.target.value })} />
        </div>
      </div>
      <button
        type="button"
        disabled={save.isPending}
        onClick={() => save.mutate()}
        className="mt-5 rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white disabled:opacity-50"
      >
        {save.isPending ? "Saving…" : "Save settings"}
      </button>
      {save.isSuccess && <p className="mt-2 text-sm font-semibold text-[var(--gold)]">Settings saved</p>}
      {save.isError && <p className="mt-2 text-sm text-[#ff8a75]">Could not save settings.</p>}
    </section>
  );
}

function InboxView() {
  const queryClient = useQueryClient();
  const listQuery = useQuery({ queryKey: ["contact-messages"], queryFn: () => api.listContactMessages({}) });
  const messages: ContactMessage[] = listQuery.data?.messages ?? [];
  const remove = useMutation({
    mutationFn: async (id: number) => await api.deleteContactMessage({ id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["contact-messages"] }),
  });

  if (listQuery.isPending) return <p className="py-10 text-center text-[var(--dim)]">Loading messages…</p>;
  if (messages.length === 0) {
    return (
      <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface-alt)] px-4 py-12 text-center">
        <p className="font-display text-2xl">Inbox is empty</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">Messages sent from the public Contact page will appear here.</p>
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {messages.map((m) => (
        <li key={m.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-display text-lg leading-snug">{m.name}</p>
            <p className="text-xs text-[var(--dim)]">{formatDate(m.createdAt)}</p>
          </div>
          {m.email && (
            <a href={`mailto:${m.email}`} className="text-sm font-semibold text-[var(--accent-soft)] underline-offset-2 hover:underline">
              {m.email}
            </a>
          )}
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[var(--dim)]">{m.message}</p>
          <button
            type="button"
            onClick={() => remove.mutate(m.id)}
            disabled={remove.isPending}
            className="mt-3 rounded-full border border-red-400/50 px-3.5 py-2 text-xs font-bold text-[#ff8a75]"
            aria-label={`Delete message from ${m.name}`}
          >
            Delete message
          </button>
        </li>
      ))}
    </ul>
  );
}

function AdminView({
  settings,
  onPreview,
}: {
  settings: Settings;
  onPreview: (slug: string) => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"articles" | "editor" | "inbox" | "settings">("articles");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const listQuery = useQuery({ queryKey: ["admin-articles"], queryFn: () => api.listAllArticles({}) });
  const inboxQuery = useQuery({ queryKey: ["contact-messages"], queryFn: () => api.listContactMessages({}) });

  useEffect(() => {
    if (listQuery.error instanceof ApiError && listQuery.error.status === 401) {
      queryClient.invalidateQueries({ queryKey: ["auth-me"] });
    }
  }, [listQuery.error, queryClient]);
  const articles = listQuery.data?.articles ?? [];
  const published = articles.filter((a) => a.status === "published").length;
  const inboxCount = inboxQuery.data?.messages.length ?? 0;

  const remove = useMutation({
    mutationFn: async (id: number) => await api.deleteArticle({ id }),
    onSuccess: () => {
      setConfirmDelete(null);
      queryClient.invalidateQueries({ queryKey: ["admin-articles"] });
      queryClient.invalidateQueries({ queryKey: ["public-articles"] });
    },
  });

  const openEditor = (id: number | null) => {
    setEditingId(id);
    setTab("editor");
  };

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl">Admin — publish &amp; manage</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {articles.length} articles · {published} published · {listQuery.data?.totalViews ?? 0} total views
          </p>
        </div>
        <button type="button" onClick={() => openEditor(null)} className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-bold text-white">
          + New article
        </button>
      </div>

      <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Admin sections">
        {(
          [
            ["articles", "Articles"],
            ["editor", "Editor"],
            ["inbox", inboxCount > 0 ? `Inbox (${inboxCount})` : "Inbox"],
            ["settings", "Settings & Ads"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`rounded-full px-4 py-2.5 text-sm font-semibold ${tab === key ? "bg-[var(--text)] text-[var(--bg)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {tab === "articles" && (
          <section>
            {listQuery.isPending && <p className="py-10 text-center text-[var(--dim)]">Loading…</p>}
            {listQuery.isSuccess && articles.length === 0 && (
              <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface-alt)] px-4 py-12 text-center">
                <p className="font-display text-2xl">No articles yet</p>
                <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">Write the first one: title, short intro, body — then attach Amazon products with Buy Now buttons.</p>
                <button type="button" onClick={() => openEditor(null)} className="mt-5 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-white">
                  Start writing
                </button>
              </div>
            )}
            <ul className="flex flex-col gap-3">
              {articles.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                  <CoverImage article={a} className="h-14 w-14 shrink-0 rounded-lg" />
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block truncate font-display text-lg leading-snug">{a.title}</span>
                    <span className="mt-0.5 block text-xs text-[var(--dim)]">
                      {a.category} · {formatDate(a.createdAt)} · {a.views} views · {a.productCount} products
                      {a.featured ? " · Featured" : ""}
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${a.status === "published" ? "bg-[var(--gold)] text-[#16130f]" : "bg-[var(--surface-alt)] text-[var(--dim)]"}`}
                  >
                    {a.status === "published" ? "Published" : "Draft"}
                  </span>
                  {a.status === "published" && (
                    <button type="button" onClick={() => onPreview(a.slug)} className="rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold">
                      View
                    </button>
                  )}
                  <button type="button" onClick={() => openEditor(a.id)} className="rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold">
                    Edit
                  </button>
                  {confirmDelete === a.id ? (
                    <span className="flex items-center gap-2">
                      <button type="button" onClick={() => remove.mutate(a.id)} disabled={remove.isPending} className="rounded-full bg-red-700 px-3.5 py-2 text-xs font-bold text-white">
                        Confirm delete
                      </button>
                      <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold">
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirmDelete(a.id)} className="rounded-full border border-red-400/50 px-3.5 py-2 text-xs font-bold text-[#ff8a75]" aria-label={`Delete ${a.title}`}>
                      Delete
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === "editor" && (
          <ArticleEditor
            key={editingId ?? "new"}
            articleId={editingId}
            tag={settings.amazonTag}
            onSaved={(id) => setEditingId(id)}
            onPreview={onPreview}
          />
        )}

        {tab === "inbox" && <InboxView />}

        {tab === "settings" && <SettingsEditor settings={settings} />}
      </div>
    </main>
  );
}

/* ---------------- admin auth gate ----------------
   Client-side gate only — the server is the source of truth and enforces
   auth on every /api/admin/* and /api/auth/me call. me() throws ApiError
   401 with no session, which is what shows the login form. */

function AdminLogin({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const setupQuery = useQuery({ queryKey: ["setup-needed"], queryFn: () => api.setupNeeded(), retry: false });

  const login = useMutation({
    mutationFn: () => api.login({ email: email.trim(), password }),
    onSuccess: () => {
      setError("");
      onLoggedIn();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 429) {
        setError("Too many login attempts. Please wait a few minutes and try again.");
      } else if (err instanceof ApiError && err.status === 401) {
        setError("Incorrect email or password.");
      } else {
        setError("Could not sign in. Please try again.");
      }
    },
  });

  return (
    <main className="mx-auto max-w-md px-4 pb-16 pt-10">
      <h1 className="font-display text-3xl">Admin sign in</h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
        Sign in with the admin account to publish and manage articles.
      </p>
      {setupQuery.data?.setupNeeded && (
        <p className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--dim)]">
          No admin account exists yet — finish the one-time server setup first, then sign in here.
        </p>
      )}
      <form
        className="mt-6 flex flex-col gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim() && password) login.mutate();
        }}
      >
        <div>
          <label className={labelCls} htmlFor="login-email">Email</label>
          <input
            id="login-email"
            className={inputCls}
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@example.com"
            required
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="login-password">Password</label>
          <input
            id="login-password"
            className={inputCls}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
        {error && <p className="text-sm text-[#ff8a75]">{error}</p>}
        <button
          type="submit"
          disabled={!email.trim() || !password || login.isPending}
          className="rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white disabled:opacity-50"
        >
          {login.isPending ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}

function AdminGate({ settings, onPreview }: { settings: Settings; onPreview: (slug: string) => void }) {
  const queryClient = useQueryClient();
  const meQuery = useQuery({ queryKey: ["auth-me"], queryFn: () => api.me(), retry: false });
  const logout = useMutation({
    mutationFn: () => api.logout(),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["auth-me"] });
      queryClient.invalidateQueries();
    },
  });

  if (meQuery.isPending) {
    return <main className="mx-auto max-w-6xl px-4 py-20 text-center text-[var(--dim)]">Checking admin session…</main>;
  }
  if (meQuery.isError || !meQuery.data?.authenticated) {
    return (
      <AdminLogin
        onLoggedIn={() => {
          queryClient.invalidateQueries({ queryKey: ["auth-me"] });
        }}
      />
    );
  }
  return (
    <div>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 pt-4 text-xs text-[var(--dim)]">
        <span>
          Signed in as <strong className="text-[var(--text)]">{meQuery.data.user?.email ?? "admin"}</strong>
        </span>
        <button
          type="button"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
          className="rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold disabled:opacity-50"
        >
          {logout.isPending ? "Signing out…" : "Log out"}
        </button>
      </div>
      <AdminView settings={settings} onPreview={onPreview} />
    </div>
  );
}

/* ---------------- root ---------------- */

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

export function App() {
  const [view, setView] = useState<View>(() => parseHash());
  const settingsQuery = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const publicQuery = useQuery({
    queryKey: ["public-articles", "", ""],
    queryFn: () => api.listPublicArticles({ limit: 60 }),
  });

  const settings: Settings = settingsQuery.data?.settings ?? FALLBACK_SETTINGS;
  const popular = useMemo(() => publicQuery.data?.popular ?? [], [publicQuery.data]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    const hash = viewToHash(view);
    if (window.location.hash !== hash) window.history.replaceState(null, "", hash);
    // Per-view SEO. Article pages set their own (richer) meta in ArticleView.
    if (view.kind === "article") return;
    clearJsonLd("article");
    clearJsonLd("breadcrumbs");
    if (view.kind === "home") {
      setDocumentMeta({ title: "Celebrations Stuff", description: settings.tagline, ogType: "website" });
    } else if (view.kind === "category") {
      const group = taxonomyGroup(view.name);
      setDocumentMeta({
        title: `${view.name} Gift Guides`,
        description: group?.blurb ?? settings.tagline,
        ogType: "website",
      });
    } else if (view.kind === "page") {
      setDocumentMeta({ title: PAGE_TITLES[view.page], description: settings.tagline, ogType: "website" });
    } else if (view.kind === "admin") {
      setDocumentMeta({ title: "Admin", description: "Admin panel for Celebrations Stuff.", ogType: "website" });
    }
  }, [view, settings.tagline]);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseHash();
      setView((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const openArticle = (slug: string) => setView({ kind: "article", slug });
  const openCategory = (name: string) => setView({ kind: "category", name });
  const openPage = (page: PageKey) => setView({ kind: "page", page });
  const isAdmin = view.kind === "admin";

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      <SiteHeader
        settings={settings}
        isAdmin={isAdmin}
        onHome={() => setView({ kind: "home" })}
        onAdmin={() => setView({ kind: "admin" })}
        onCategory={openCategory}
      />
      <div className="flex-1">
        {view.kind === "home" && (
          <HomeView settings={settings} onOpen={openArticle} onAdmin={() => setView({ kind: "admin" })} onCategory={openCategory} />
        )}
        {view.kind === "article" && (
          <ArticleView
            key={view.slug}
            slug={view.slug}
            settings={settings}
            popular={popular}
            onOpen={openArticle}
            onHome={() => setView({ kind: "home" })}
            onCategory={openCategory}
            onPage={openPage}
          />
        )}
        {view.kind === "category" && (
          <CategoryView
            key={view.name}
            name={view.name}
            settings={settings}
            onOpen={openArticle}
            onCategory={openCategory}
            onHome={() => setView({ kind: "home" })}
          />
        )}
        {view.kind === "page" && <StaticPageView key={view.page} page={view.page} />}
        {view.kind === "admin" && <AdminGate settings={settings} onPreview={openArticle} />}
      </div>
      {!isAdmin && (
        <SiteFooter settings={settings} onHome={() => setView({ kind: "home" })} onCategory={openCategory} onPage={openPage} />
      )}
    </div>
  );
}
