import { Fragment, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type Article, type ArticleSummary, type Product } from "../api";
import { articleJsonLd, breadcrumbJsonLd, clearAllJsonLd, setDocumentMeta, setJsonLd } from "../seo";
import { articleHref, categoryHref } from "../taxonomy";
import { formatDate, parseArticleSections, readTime, slugToTitleFallback, type FaqItem } from "../utils";
import {
  AdSlot,
  AffiliateButton,
  AppLink,
  Breadcrumbs,
  CoverImage,
  ProductImage,
  type Settings,
} from "../components/SharedUi";
import { NotFoundView } from "./InfoPages";

export interface ArticleDetailSsrPayload {
  slug: string;
  article: Article | null;
  products: Product[];
  related: ArticleSummary[];
  popular?: ArticleSummary[];
  referencedArticles?: ArticleSummary[];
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
                <CoverImage article={target} className="h-full w-full object-cover" width={200} height={125} sizes="96px" />
              </div>
            ) : null}
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-soft)]">
                {category}
              </span>
              <h3 className="font-display text-base font-bold text-[var(--text)] group-hover:text-[var(--accent)] line-clamp-2">
                {title}
              </h3>
            </div>
          </AppLink>
        );
      })}
    </div>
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
        <div className="relative flex aspect-[4/3] w-full items-center justify-center bg-white p-3 sm:w-2/5 sm:shrink-0 sm:border-r sm:border-[var(--border)]">
          <ProductImage product={product} eager={eager} className="h-full w-full object-contain" />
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
                <AffiliateButton url={product.amazonUrl} tag={tag} label="Buy Now" className="w-full sm:w-auto" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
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
              eager={!article.coverImageUrl && sec.rank === 1}
            />
          )}

          {secIdx === adInsertionIndex && settings.adsEnabled && settings.inArticleAdCode && (
            <div className="not-prose my-8">
              <AdSlot code={settings.inArticleAdCode} enabled={settings.adsEnabled} label="In-article advertisement" />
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

export default function ArticleView({
  slug,
  settings,
  initialDetail,
  onCategoriesLoaded,
  onNavigate,
}: {
  slug: string;
  settings: Settings;
  initialDetail?: ArticleDetailSsrPayload;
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
    () => [...(query.data?.referencedArticles ?? []), ...related, ...popular],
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
