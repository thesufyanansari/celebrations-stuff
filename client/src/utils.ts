/** Shared pure UI/URL helpers for public views and lazy-loaded admin panel. */

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function readTime(content: string): number {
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

/** Generate responsive srcset for Unsplash cover/product URLs to improve LCP/CWV. */
export function responsiveImageProps(url: string, sizes: string): { src: string; srcSet?: string; sizes?: string } {
  try {
    const u = new URL(url);
    if (u.hostname === "images.unsplash.com") {
      const makeUrl = (w: number) => {
        const copy = new URL(u.toString());
        copy.searchParams.set("w", String(w));
        copy.searchParams.set("auto", "format");
        copy.searchParams.set("fit", "crop");
        copy.searchParams.set("q", "80");
        return `${copy.toString()} ${w}w`;
      };
      return {
        src: url,
        srcSet: [makeUrl(480), makeUrl(800), makeUrl(1200)].join(", "),
        sizes,
      };
    }
  } catch {
    // Non-URL string: return as-is.
  }
  return { src: url };
}

