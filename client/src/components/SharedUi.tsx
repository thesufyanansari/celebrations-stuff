import { useState, type AnchorHTMLAttributes } from "react";
import { type ApiResponse, type ArticleSummary, type Product, type api } from "../api";
import { articleHref, categoryHref } from "../taxonomy";
import { articleReadTime, formatDate, responsiveImageProps, withTag } from "../utils";

export type Settings = ApiResponse<typeof api, "getSettings">["settings"];

export function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function pageNumbers(current: number, total: number): (number | "ellipsis")[] {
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

export function AppLink({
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

export function AdSlot({ code, enabled, label }: { code: string; enabled: boolean; label: string }) {
  if (!enabled || !code.trim()) return null;
  return (
    <div
      className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]"
      aria-label={label}
      dangerouslySetInnerHTML={{ __html: code }}
    />
  );
}

export function AffiliateButton({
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

export function CoverImage({
  article,
  className,
  eager,
  width = 1200,
  height = 750,
  sizes = "(max-width: 640px) 92vw, (max-width: 1024px) 46vw, 380px",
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
  const defaultW = eager ? 800 : Math.min(480, width);
  const imgProps = responsiveImageProps(article.coverImageUrl, sizes, defaultW);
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

export function ProductImage({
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
  const imgProps = responsiveImageProps(product.imageUrl, "(max-width: 640px) 85vw, 360px", 500);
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

export function ArticleCard({ article, onNavigate }: { article: ArticleSummary; onNavigate: (href: string) => void }) {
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

export function Pagination({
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

export function Breadcrumbs({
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
