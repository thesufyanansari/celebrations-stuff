/** Shared pure UI/URL helpers for public views and lazy-loaded admin panel. */

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function readTime(content: string): number {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

export function articleReadTime(article: { readTimeMinutes?: number; content?: string }): number {
  if (typeof article.readTimeMinutes === "number" && article.readTimeMinutes > 0) {
    return article.readTimeMinutes;
  }
  return article.content ? readTime(article.content) : 1;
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

const PROXIED_COVER_HOSTS = new Set([
  "i.postimg.cc",
  "postimg.cc",
  "drive.google.com",
  "lh3.googleusercontent.com",
]);

const AMAZON_SIZE_RE = /(\._(?:AC_)?SL\d+_\.|\._AC_\.)(jpg|jpeg|png|webp)$/i;

/**
 * Generate responsive srcset & optimized image URLs for product cards and article covers.
 * - Amazon affiliate images remain directly on Amazon CDN using native _AC_SL{w}_ sizing.
 * - Site-owned covers (Postimg / Google Drive) route through /api/media/image for WebP resizing & CDN caching.
 */
export function responsiveImageProps(
  url: string,
  sizes: string,
  defaultWidth = 480,
): { src: string; srcSet?: string; sizes?: string } {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();

    if (host.endsWith("media-amazon.com") || host.endsWith("ssl-images-amazon.com")) {
      if (AMAZON_SIZE_RE.test(u.pathname)) {
        const makeAmazon = (w: number) => {
          const copy = new URL(u.toString());
          copy.pathname = copy.pathname.replace(AMAZON_SIZE_RE, (_, __, ext) => `._AC_SL${w}_.${ext}`);
          return copy.toString();
        };
        const defW = defaultWidth >= 700 ? 800 : 500;
        return {
          src: makeAmazon(defW),
          srcSet: (defaultWidth >= 700 ? [360, 500, 800] : [360, 500]).map((w) => `${makeAmazon(w)} ${w}w`).join(", "),
          sizes,
        };
      }
      return { src: url };
    }

    if (PROXIED_COVER_HOSTS.has(host)) {
      const makeMedia = (w: number) => `/api/media/image?url=${encodeURIComponent(url)}&w=${w}`;
      const defW = defaultWidth >= 1000 ? 1200 : defaultWidth >= 700 ? 800 : defaultWidth >= 560 ? 640 : 480;
      const widths = defaultWidth >= 700 ? [160, 480, 640, 800, 1200] : [160, 480, 640];
      return {
        src: makeMedia(defW),
        srcSet: widths.map((w) => `${makeMedia(w)} ${w}w`).join(", "),
        sizes,
      };
    }

    if (host === "images.unsplash.com") {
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

export interface ArticleProductLike {
  id: number;
  articleId?: number;
  title: string;
  imageUrl?: string;
  price?: string;
  shortNote?: string;
  amazonUrl?: string;
  badge?: string;
  sortOrder?: number;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface ArticleSection<T extends ArticleProductLike = ArticleProductLike> {
  heading: string | null;
  headingNumber: number | null;
  headingTitle: string;
  blocks: string[];
  product?: T;
  rank?: number;
  isFaq?: boolean;
  faqItems?: FaqItem[];
  isRelated?: boolean;
  relatedSlugs?: string[];
}

export interface ParsedArticleSections<T extends ArticleProductLike = ArticleProductLike> {
  sections: ArticleSection<T>[];
  unassigned: T[];
}

export function extractAsin(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
  return m ? m[1]!.toUpperCase() : null;
}

export function extractInternalArticleSlugs(textOrBlocks: string | string[]): string[] {
  const text = Array.isArray(textOrBlocks) ? textOrBlocks.join("\n") : textOrBlocks;
  const matches = text.matchAll(/https?:\/\/(?:www\.)?celebrationsstuff\.com\/blog\/([a-z0-9-]+)\/?/gi);
  const slugs: string[] = [];
  const seen = new Set<string>();
  for (const m of matches) {
    const slug = m[1]?.toLowerCase();
    if (slug && !seen.has(slug)) {
      seen.add(slug);
      slugs.push(slug);
    }
  }
  return slugs;
}

export function slugToTitleFallback(slug: string): string {
  return slug
    .replace(/^(\d+)-/, "$1 ")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function parseFaqSection(blocks: string[]): FaqItem[] {
  const items: FaqItem[] = [];
  let currentQ: string | null = null;
  let currentAnsLines: string[] = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      if (/^As an Amazon Associate/i.test(line) || /^Disclosure:/i.test(line)) {
        continue;
      }

      const isQPrefix = /^Q[:.]\s*/i.test(line);
      const isHeadingQ = /^###\s+/i.test(line);
      const isQuestionMark = line.endsWith("?") && line.length < 220;

      if (isQPrefix || isHeadingQ || isQuestionMark) {
        if (currentQ) {
          const ans = currentAnsLines.join("\n\n").trim();
          if (ans) {
            items.push({ question: currentQ, answer: ans });
          }
          currentAnsLines = [];
        }
        let cleanQ = line;
        if (isQPrefix) cleanQ = cleanQ.replace(/^Q[:.]\s*/i, "");
        if (isHeadingQ) cleanQ = cleanQ.replace(/^###\s*/, "");
        currentQ = cleanQ.trim();
      } else {
        let cleanA = line;
        if (/^A[:.]\s*/i.test(cleanA)) cleanA = cleanA.replace(/^A[:.]\s*/i, "");
        if (currentQ) {
          currentAnsLines.push(cleanA.trim());
        }
      }
    }
  }

  if (currentQ) {
    const ans = currentAnsLines.join("\n\n").trim();
    if (ans) {
      items.push({ question: currentQ, answer: ans });
    }
  }

  return items;
}

export function canonicalizeTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/[''""`]/g, "")
    .replace(/[^a-z0-9]/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function matchSectionToProduct<T extends ArticleProductLike>(
  headingText: string,
  articleProducts: T[],
  usedProductIds: Set<number>,
): T | null {
  const cleanHeading = headingText.replace(/^#+\s*/, "").trim();
  const numMatch = cleanHeading.match(/^(\d+)\.\s*(.*)$/);
  const headingNumber = numMatch ? parseInt(numMatch[1], 10) : null;
  const headingTitle = numMatch ? numMatch[2].trim() : cleanHeading;
  const canonHeading = canonicalizeTitle(headingTitle);

  const availableProducts = articleProducts.filter((p) => !usedProductIds.has(p.id));

  // Strategy 1: Heading number AND title match (most specific & stable)
  if (headingNumber !== null) {
    const candidate = availableProducts.find((p) => {
      const canonProd = canonicalizeTitle(p.title);
      const isTitleMatch =
        canonProd === canonHeading ||
        canonProd.startsWith(canonHeading) ||
        canonHeading.startsWith(canonProd);
      const sort = typeof p.sortOrder === "number" ? p.sortOrder : -1;
      const idx = articleProducts.indexOf(p);
      const isNumMatch = sort === headingNumber - 1 || idx === headingNumber - 1;
      return isTitleMatch && isNumMatch;
    });
    if (candidate) return candidate;
  }

  // Strategy 2: Exact canonical title match
  const exactTitleMatch = availableProducts.find((p) => canonicalizeTitle(p.title) === canonHeading);
  if (exactTitleMatch) return exactTitleMatch;

  // Strategy 3: Substring title match (only if title length is meaningful)
  const partialTitleMatch = availableProducts.find((p) => {
    const canonProd = canonicalizeTitle(p.title);
    return (
      canonProd.length > 10 &&
      canonHeading.length > 10 &&
      (canonProd.startsWith(canonHeading) || canonHeading.startsWith(canonProd))
    );
  });
  if (partialTitleMatch) return partialTitleMatch;

  // Strategy 4: Numbered match with word overlap (e.g. if title is slightly rephrased in heading)
  if (headingNumber !== null) {
    const numCandidate = availableProducts.find((p) => {
      const sort = typeof p.sortOrder === "number" ? p.sortOrder : -1;
      const idx = articleProducts.indexOf(p);
      return sort === headingNumber - 1 || idx === headingNumber - 1;
    });
    if (numCandidate) {
      const headingWords = new Set(canonHeading.split(" ").filter((w) => w.length > 2));
      const prodWords = new Set(canonicalizeTitle(numCandidate.title).split(" ").filter((w) => w.length > 2));
      if (headingWords.size > 0 && prodWords.size > 0) {
        let common = 0;
        for (const w of headingWords) {
          if (prodWords.has(w)) common++;
        }
        if (common >= Math.min(2, headingWords.size)) {
          return numCandidate;
        }
      }
    }
  }

  return null;
}

export function parseArticleSections<T extends ArticleProductLike>(
  content: string,
  articleTitle: string,
  articleProducts: T[],
): ParsedArticleSections<T> {
  const rawBlocks = content
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  // Skip leading duplicate ## <Article Title> if present
  if (rawBlocks.length > 0 && rawBlocks[0].startsWith("## ")) {
    const headingText = rawBlocks[0].slice(3).trim().toLowerCase();
    if (headingText === articleTitle.trim().toLowerCase()) {
      rawBlocks.shift();
    }
  }

  const sections: ArticleSection<T>[] = [];
  let currentSection: ArticleSection<T> = {
    heading: null,
    headingNumber: null,
    headingTitle: "",
    blocks: [],
  };

  for (const block of rawBlocks) {
    if (block.startsWith("## ")) {
      // If the block contains multiple lines, the first line is the heading
      const lines = block
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const headingLine = lines[0]!;
      const remainingLines = lines.slice(1);

      if (currentSection.heading !== null || currentSection.blocks.length > 0) {
        sections.push(currentSection);
      }

      const cleanHeading = headingLine.replace(/^##\s*/, "").trim();
      const numMatch = cleanHeading.match(/^(\d+)\.\s*(.*)$/);
      currentSection = {
        heading: headingLine,
        headingNumber: numMatch ? parseInt(numMatch[1], 10) : null,
        headingTitle: numMatch ? numMatch[2].trim() : cleanHeading,
        blocks: remainingLines.length > 0 ? [remainingLines.join("\n")] : [],
      };
    } else {
      currentSection.blocks.push(block);
    }
  }

  if (currentSection.heading !== null || currentSection.blocks.length > 0) {
    sections.push(currentSection);
  }

  // Tag FAQ, related guides sections, and match products
  const usedProductIds = new Set<number>();
  let rankCounter = 0;
  for (const section of sections) {
    const headingClean = (section.headingTitle || "").toLowerCase();
    if (
      section.heading &&
      (headingClean.includes("frequently asked questions") ||
        headingClean === "faq" ||
        headingClean.startsWith("faq"))
    ) {
      section.isFaq = true;
      section.faqItems = parseFaqSection(section.blocks);
    } else if (
      section.heading &&
      (/^(?:more|related)\s+.*(?:ideas|guides|picks|decor|fashion|gifts|stuff)/i.test(section.headingTitle) ||
        extractInternalArticleSlugs(section.blocks).length > 0)
    ) {
      const slugs = extractInternalArticleSlugs(section.blocks);
      if (slugs.length > 0) {
        section.isRelated = true;
        section.relatedSlugs = slugs;
      }
    }

    if (section.heading && !section.isFaq && !section.isRelated) {
      const matched = matchSectionToProduct(section.heading, articleProducts, usedProductIds);
      if (matched) {
        usedProductIds.add(matched.id);
        rankCounter++;
        section.product = matched;
        section.rank = section.headingNumber ?? rankCounter;
        // Clean out raw markdown image or link blocks if present in content
        section.blocks = section.blocks.filter((b) => {
          const trimmed = b.trim();
          if (/^!\[.*?\]\(.*?\)$/.test(trimmed)) return false;
          if (/^\[(Buy Now|Check on Amazon|Check out|View on Amazon).*?\]\(.*?\)$/i.test(trimmed)) return false;
          return true;
        });
      }
    }
  }

  const unassigned = articleProducts.filter((p) => !usedProductIds.has(p.id));

  return { sections, unassigned };
}


