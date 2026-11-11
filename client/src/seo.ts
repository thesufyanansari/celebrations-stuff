/**
 * SEO metadata & JSON-LD manager synchronized with server-rendered head tags
 * so client-side navigation never creates duplicate meta/canonical/schema nodes.
 */

export interface MetaInput {
  title: string;
  description: string;
  canonical?: string;
  robots?: string;
  ogType?: "website" | "article";
  ogImage?: string;
  publishedTime?: string;
  modifiedTime?: string;
  section?: string;
}

const SITE_NAME = "Celebrations Stuff";

function removeMeta(attr: "name" | "property", key: string) {
  document.head.querySelectorAll(`meta[${attr}="${key}"]`).forEach((el) => el.remove());
}

function upsertMeta(attr: "name" | "property", key: string, content: string) {
  const matches = document.head.querySelectorAll<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  matches.forEach((el, idx) => {
    if (idx > 0) el.remove();
  });
  let el = matches[0];
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    el.setAttribute("data-seo", "managed");
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonical(href?: string) {
  const matches = document.head.querySelectorAll<HTMLLinkElement>('link[rel="canonical"]');
  if (!href) {
    matches.forEach((el) => el.remove());
    return;
  }
  matches.forEach((el, idx) => {
    if (idx > 0) el.remove();
  });
  let el = matches[0];
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    el.setAttribute("data-seo", "managed");
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

export function setDocumentMeta(input: MetaInput) {
  const fullTitle = input.title === SITE_NAME ? SITE_NAME : `${input.title} | ${SITE_NAME}`;
  document.title = fullTitle;

  const currentUrl = `${window.location.origin}${window.location.pathname}`;
  const canonicalUrl = input.canonical;
  const ogUrl = canonicalUrl ?? currentUrl;

  upsertMeta("name", "description", input.description);
  upsertMeta("name", "robots", input.robots ?? "index, follow");
  upsertMeta("property", "og:title", fullTitle);
  upsertMeta("property", "og:description", input.description);
  upsertMeta("property", "og:type", input.ogType ?? "website");
  upsertMeta("property", "og:url", ogUrl);
  upsertMeta("property", "og:site_name", SITE_NAME);

  if (input.ogImage) upsertMeta("property", "og:image", input.ogImage);
  else removeMeta("property", "og:image");

  upsertMeta("name", "twitter:card", input.ogImage ? "summary_large_image" : "summary");
  upsertMeta("name", "twitter:title", fullTitle);
  upsertMeta("name", "twitter:description", input.description);

  if (input.ogImage) upsertMeta("name", "twitter:image", input.ogImage);
  else removeMeta("name", "twitter:image");

  if (input.publishedTime) upsertMeta("property", "article:published_time", input.publishedTime);
  else removeMeta("property", "article:published_time");

  if (input.modifiedTime) upsertMeta("property", "article:modified_time", input.modifiedTime);
  else removeMeta("property", "article:modified_time");

  if (input.section) upsertMeta("property", "article:section", input.section);
  else removeMeta("property", "article:section");

  upsertCanonical(canonicalUrl);
}

/** Inject (replacing any previous script with the same id) a JSON-LD block. */
export function setJsonLd(id: string, data: Record<string, unknown> | Record<string, unknown>[]) {
  document.head.querySelectorAll(`script[data-jsonld="${id}"]`).forEach((el) => el.remove());
  const el = document.createElement("script");
  el.type = "application/ld+json";
  el.setAttribute("data-jsonld", id);
  el.textContent = JSON.stringify(data);
  document.head.appendChild(el);
}

export function clearAllJsonLd() {
  document.head.querySelectorAll('script[type="application/ld+json"]').forEach((el) => el.remove());
}

export function websiteJsonLd(description: string) {
  const base = `${window.location.origin}/`;
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: base,
    description,
    potentialAction: {
      "@type": "SearchAction",
      target: `${window.location.origin}/search/?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

export function organizationJsonLd() {
  const base = `${window.location.origin}/`;
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: base,
    logo: `${window.location.origin}/favicon.png`,
  };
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
    "@type": "BlogPosting",
    headline: input.title,
    description: input.description,
    url: input.url,
    mainEntityOfPage: input.url,
    ...(input.image ? { image: [input.image] } : {}),
    datePublished: input.datePublished,
    dateModified: input.dateModified,
    articleSection: input.category,
    author: { "@type": "Organization", name: SITE_NAME, url: `${window.location.origin}/` },
    publisher: {
      "@type": "Organization",
      name: SITE_NAME,
      url: `${window.location.origin}/`,
      logo: { "@type": "ImageObject", url: `${window.location.origin}/favicon.png` },
    },
  };
}

export function collectionJsonLd(name: string, description: string, url: string) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name,
    description,
    url,
  };
}

export function pageJsonLd(type: "AboutPage" | "ContactPage" | "WebPage", name: string, description: string, url: string) {
  return {
    "@context": "https://schema.org",
    "@type": type,
    name,
    description,
    url,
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
