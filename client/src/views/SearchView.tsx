import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type ArticleSummary } from "../api";
import { AppLink, ArticleCard, Breadcrumbs } from "../components/SharedUi";

export interface SearchSsrPayload {
  query: string;
  articles: ArticleSummary[];
  total: number;
}

export default function SearchView({
  initialQuery,
  ssrSearch,
  onNavigate,
}: {
  initialQuery: string;
  ssrSearch?: SearchSsrPayload;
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
            <>
              <h2 className="sr-only">Matching guides</h2>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {results.map((a) => (
                  <ArticleCard key={a.id} article={a} onNavigate={onNavigate} />
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
}
