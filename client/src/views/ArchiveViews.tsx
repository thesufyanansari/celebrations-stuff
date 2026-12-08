import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type ArticleSummary } from "../api";
import { breadcrumbJsonLd, clearAllJsonLd, collectionJsonLd, setDocumentMeta, setJsonLd } from "../seo";
import { findCategoryBySlugOrName, parentGroupForCategory, slugifyCategory, type CategoryDef } from "../taxonomy";
import {
  AdSlot,
  AppLink,
  ArticleCard,
  Breadcrumbs,
  Pagination,
  scrollToId,
  type Settings,
} from "../components/SharedUi";
import { NotFoundView } from "./InfoPages";

const BLOG_PAGE_SIZE = 12;
const CATEGORY_PAGE_SIZE = 20;

export interface ArchiveSsrPayload {
  articles: ArticleSummary[];
  page: number;
  totalPages: number;
  total: number;
  totalAll: number;
  category: string;
}

export interface CategorySsrPayload {
  slug: string;
  catDef: CategoryDef;
  articles: ArticleSummary[];
  page: number;
  totalPages: number;
  total: number;
}

function buildBlogHref(page: number, category: string): string {
  const params = new URLSearchParams();
  if (category && category !== "all") params.set("category", category);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/blog/?${qs}` : "/blog/";
}

export function BlogArchiveView({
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
  ssrArchive?: ArchiveSsrPayload;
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
  const isOutOfRange = !query.isPending && !query.isError && page > totalPages;
  const totalAll = query.data?.totalAll ?? query.data?.total ?? paged.length;

  useEffect(() => {
    if (query.isPending) return;
    clearAllJsonLd();
    if (isOutOfRange) {
      setDocumentMeta({
        title: "Page Not Found (404)",
        description: "The requested page could not be found on Celebrations Stuff.",
        robots: "noindex, nofollow",
      });
      return;
    }
    const base = window.location.origin;
    const desc =
      "Browse all editorial buying guides, gift roundups, kitchen essentials, and curated Amazon recommendations from Celebrations Stuff.";
    const isFiltered = selectedCat !== "all";
    const canonical = page > 1 ? `${base}/blog/?page=${page}` : `${base}/blog/`;
    setDocumentMeta({
      title: page > 1 ? `Blog & All Buying Guides — Page ${page}` : "Blog & All Buying Guides",
      description: desc,
      canonical: isFiltered ? undefined : canonical,
      robots: isFiltered ? "noindex, follow" : "index, follow",
    });
    setJsonLd("collection", collectionJsonLd("Blog & All Buying Guides", desc, canonical));
    setJsonLd("breadcrumbs", breadcrumbJsonLd([{ name: "Home", url: `${base}/` }, { name: "Blog", url: `${base}/blog/` }]));
  }, [query.isPending, isOutOfRange, page, selectedCat]);

  if (isOutOfRange) {
    return <NotFoundView onNavigate={onNavigate} />;
  }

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
          <h2 className="sr-only">Published guides</h2>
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

export function CategoryView({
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
  ssrCategory?: CategorySsrPayload;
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

  const isOutOfRange = !loading && !error && page > totalPages;

  useEffect(() => {
    if (loading) return;
    clearAllJsonLd();
    if (!catDef || isOutOfRange) {
      setDocumentMeta({
        title: "Page Not Found (404)",
        description: "The requested page could not be found on Celebrations Stuff.",
        robots: "noindex, nofollow",
      });
      return;
    }
    const base = window.location.origin;
    const baseCanonical = `${base}/category/${catDef.slug}/`;
    const canonical = page > 1 ? `${baseCanonical}?page=${page}` : baseCanonical;
    const isIndexable = totalCount > 0;
    setDocumentMeta({
      title:
        page > 1
          ? `${catDef.name} — Page ${page} — Buying Guides & Finds`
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
  }, [loading, catDef, parentGroup, totalCount, page, isOutOfRange]);

  if (loading && !catDef) {
    return (
      <main id="main-content" className="mx-auto max-w-6xl px-4 py-16 text-center text-[var(--text-muted)]">
        Loading category…
      </main>
    );
  }

  if (!catDef || isOutOfRange) {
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
