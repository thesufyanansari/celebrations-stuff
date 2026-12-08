import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type ApiResponse, type Article, type ArticleSummary, type FeaturedProduct, type HomeDataResponse } from "./api";
import {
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
  type CategoryDef,
} from "./taxonomy";
import { articleReadTime, formatDate } from "./utils";
import logoUrl from "./assets/logo.png";
import {
  AdSlot,
  AffiliateButton,
  AppLink,
  ArticleCard,
  CoverImage,
  ProductImage,
} from "./components/SharedUi";
import type { StaticPageKey } from "./views/InfoPages";

function lazyWithPreload<T extends ComponentType<any>>(loader: () => Promise<{ default: T }>) {
  let Loaded: T | null = null;
  let promise: Promise<{ default: T }> | null = null;
  const load = () => {
    if (!promise) {
      promise = loader().then((mod) => {
        Loaded = mod.default;
        return mod;
      });
    }
    return promise;
  };
  const LazyComp = lazy(load);
  const Wrapper = (props: ComponentProps<T>) => (Loaded ? <Loaded {...props} /> : <LazyComp {...props} />);
  return Object.assign(Wrapper, { preload: load });
}

const AdminPanel = lazy(() => import("./AdminPanel"));
const ArticleView = lazyWithPreload(() => import("./views/ArticleView"));
const SearchView = lazyWithPreload(() => import("./views/SearchView"));
const BlogArchiveView = lazyWithPreload(() =>
  import("./views/ArchiveViews").then((m) => ({ default: m.BlogArchiveView })),
);
const CategoryView = lazyWithPreload(() =>
  import("./views/ArchiveViews").then((m) => ({ default: m.CategoryView })),
);
const ContactView = lazyWithPreload(() => import("./views/InfoPages").then((m) => ({ default: m.ContactView })));
const StaticPageView = lazyWithPreload(() =>
  import("./views/InfoPages").then((m) => ({ default: m.StaticPageView })),
);
const NotFoundView = lazyWithPreload(() => import("./views/InfoPages").then((m) => ({ default: m.NotFoundView })));

type Product = ApiResponse<typeof api, "getArticle">["products"][number];
type Settings = ApiResponse<typeof api, "getSettings">["settings"];

type RouteState =
  | { kind: "home" }
  | { kind: "blog"; page: number; category: string }
  | { kind: "article"; slug: string }
  | { kind: "category"; slug: string; page: number }
  | { kind: "search"; query: string }
  | { kind: "page"; page: StaticPageKey }
  | { kind: "admin"; mode: "login" | "dashboard" }
  | { kind: "not-found" };

const STATIC_PAGE_SEO: Record<
  Exclude<StaticPageKey, "contact">,
  {
    title: string;
    metaTitle: string;
    description: string;
    schemaType: "AboutPage" | "WebPage";
  }
> = {
  about: {
    title: "About Celebrations Stuff",
    metaTitle: "About Us",
    description:
      "Learn how Celebrations Stuff researches gift guides, kitchen upgrades, home essentials, and Amazon product recommendations.",
    schemaType: "AboutPage",
  },
  "affiliate-disclosure": {
    title: "Affiliate Disclosure",
    metaTitle: "Affiliate Disclosure",
    description:
      "Full disclosure of how Celebrations Stuff participates in the Amazon Services LLC Associates Program and displays advertisements.",
    schemaType: "WebPage",
  },
  "privacy-policy": {
    title: "Privacy Policy",
    metaTitle: "Privacy Policy",
    description:
      "How Celebrations Stuff handles anonymous usage metrics, contact form submissions, cookies, and third-party affiliate or ad links.",
    schemaType: "WebPage",
  },
  "terms-and-conditions": {
    title: "Terms & Conditions",
    metaTitle: "Terms & Conditions",
    description:
      "Terms governing the use of Celebrations Stuff editorial content, outbound Amazon links, and intellectual property.",
    schemaType: "WebPage",
  },
  disclaimer: {
    title: "Disclaimer",
    metaTitle: "Disclaimer",
    description: "Editorial, pricing, product safety, and affiliate disclaimers for Celebrations Stuff.",
    schemaType: "WebPage",
  },
};

export async function preloadInitialRoute(): Promise<void> {
  const initial = parseLocation();
  if (initial.kind === "blog") await BlogArchiveView.preload();
  else if (initial.kind === "category") await CategoryView.preload();
  else if (initial.kind === "article") await ArticleView.preload();
  else if (initial.kind === "search") await SearchView.preload();
  else if (initial.kind === "page") {
    if (initial.page === "contact") await ContactView.preload();
    else await StaticPageView.preload();
  } else if (initial.kind === "not-found") await NotFoundView.preload();
}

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
        const copy = STATIC_PAGE_SEO[route.page];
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
        <Suspense
          fallback={
            <main className="mx-auto max-w-6xl px-4 py-16 text-center text-sm text-[var(--text-muted)]">
              Loading guide…
            </main>
          }
        >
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
        </Suspense>
      </div>
      <SiteFooter settings={settings} onNavigate={navigate} />
    </div>
  );
}
