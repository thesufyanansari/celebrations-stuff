/**
 * Small SEO helper: sets document.title and the description / canonical /
 * Open Graph / Twitter meta tags for the current view, and injects (or
 * replaces) JSON-LD scripts. No router library — App.tsx calls this from
 * effects as the in-memory view changes.
 */

export interface MetaInput {
  title: string;
  description: string;
  /** Full canonical URL (including hash route, e.g. .../#/article/slug). */
  canonical?: string;
  ogType?: "website" | "article";
  ogImage?: string;
  publishedTime?: string;
  section?: string;
}

const SITE_NAME = "Celebrations Stuff";

function upsertMeta(attr: "name" | "property", key: string, content: string) {
  const selector = `meta[${attr}="${key}"]`;
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

export function setDocumentMeta(input: MetaInput) {
  const fullTitle = input.title === SITE_NAME ? SITE_NAME : `${input.title} | ${SITE_NAME}`;
  document.title = fullTitle;
  const url = input.canonical ?? `${window.location.origin}${window.location.pathname}${window.location.hash}`;
  upsertMeta("name", "description", input.description);
  upsertMeta("property", "og:title", fullTitle);
  upsertMeta("property", "og:description", input.description);
  upsertMeta("property", "og:type", input.ogType ?? "website");
  upsertMeta("property", "og:url", url);
  upsertMeta("property", "og:site_name", SITE_NAME);
  if (input.ogImage) upsertMeta("property", "og:image", input.ogImage);
  upsertMeta("name", "twitter:card", input.ogImage ? "summary_large_image" : "summary");
  upsertMeta("name", "twitter:title", fullTitle);
  upsertMeta("name", "twitter:description", input.description);
  if (input.ogImage) upsertMeta("name", "twitter:image", input.ogImage);
  if (input.publishedTime) upsertMeta("property", "article:published_time", input.publishedTime);
  if (input.section) upsertMeta("property", "article:section", input.section);
  upsertLink("canonical", url);
}

/** Inject (replacing any previous one with the same id) a JSON-LD script. */
export function setJsonLd(id: string, data: Record<string, unknown> | Record<string, unknown>[]) {
  const existing = document.head.querySelector(`script[data-jsonld="${id}"]`);
  existing?.remove();
  const el = document.createElement("script");
  el.type = "application/ld+json";
  el.setAttribute("data-jsonld", id);
  el.textContent = JSON.stringify(data);
  document.head.appendChild(el);
}

/** Remove JSON-LD scripts injected for a previous view (e.g. article). */
export function clearJsonLd(id: string) {
  document.head.querySelector(`script[data-jsonld="${id}"]`)?.remove();
}

export function articleJsonLd(input: {
  title: string;
  description: string;
  url: string;
  image?: string;
  datePublished: string;
  dateModified: string;
  category: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: input.title,
    description: input.description,
    url: input.url,
    ...(input.image ? { image: [input.image] } : {}),
    datePublished: input.datePublished,
    dateModified: input.dateModified,
    articleSection: input.category,
    author: { "@type": "Organization", name: SITE_NAME, url: window.location.origin },
    publisher: { "@type": "Organization", name: SITE_NAME, url: window.location.origin },
  };
}

export function breadcrumbJsonLd(items: { name: string; url: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  };
}
