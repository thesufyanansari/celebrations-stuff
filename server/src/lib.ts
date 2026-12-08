/** Pure helpers — no DB, no Express. Unit-testable in isolation. */

/** Identical to the original actions.ts slugify. */
export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "article"
  );
}

/**
 * Append ?tag=<amazonTag> to an Amazon URL only if no `tag` param is
 * already present. Non-Amazon URLs are returned unchanged.
 * Same behaviour as the frontend `withTag` in client/src/App.tsx.
 */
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

/**
 * Validate an Amazon URL before saving: must be http(s) and its host must
 * contain "amazon." (e.g. amazon.com, www.amazon.co.uk, smile.amazon.com).
 */
export function isValidAmazonUrl(url: string): boolean {
  if (!url.trim()) return true; // empty = no link, allowed (original allows "")
  try {
    const u = new URL(url.trim());
    return (u.protocol === "http:" || u.protocol === "https:") && /amazon\./i.test(u.hostname);
  } catch {
    return false;
  }
}

export function isValidHttpUrl(url: string): boolean {
  if (!url.trim()) return true;
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** Escape text for insertion into prerendered HTML. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Strip markdown headings/list markers for a plain-text meta description. */
export function plainText(markdown: string, max = 160): string {
  const t = markdown
    .replace(/[#>*`\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** Structured JSON log line. Never log secrets, passwords, cookies or tokens. */
export function log(level: "info" | "warn" | "error", msg: string, meta: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...meta });
  if (level === "error") console.error(line);
  else console.log(line);
}

export type ErrorCauseSummary = {
  depth: number;
  name: string;
  message: string;
  code?: string;
  errno?: number;
  sqlState?: string;
  sqlMessage?: string;
  syscall?: string;
  address?: string;
  port?: number;
  fatal?: boolean;
  errors?: ErrorCauseSummary[];
};

export type ErrorDiagnosticDetails = {
  error: string;
  name: string;
  code?: string;
  errno?: number;
  sqlState?: string;
  sqlMessage?: string;
  syscall?: string;
  address?: string;
  port?: number;
  causeMessage?: string;
  causes?: ErrorCauseSummary[];
};

const SECRET_ENV_KEYS = ["DB_PASSWORD", "SESSION_SECRET", "ADMIN_PASSWORD"] as const;

/** Strip query parameter values, connection strings, tokens, and env secrets from error text. */
export function sanitizeErrorMessage(raw: string): string {
  let text = raw.replace(/\r?\nparams:[\s\S]*$/i, "\nparams: [REDACTED]");
  text = text.replace(/\b(?:mysql2?|mariadb|postgres(?:ql)?|mongodb(?:\+srv)?|rediss?):\/\/[^\s"'`<>]+/gi, "[REDACTED_DATABASE_URL]");
  text = text.replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^:@/\s]+):([^@/\s]+)@/g, "$1[REDACTED]@");
  text = text.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi, "$1 [REDACTED]");
  text = text.replace(
    /\b(DATABASE_URL|SESSION_SECRET|ADMIN_PASSWORD|DB_PASSWORD|cs_session|cs_csrf|x-csrf-token|password|passwd|pwd|secret|token|authorization|cookie)\s*=\s*("[^"]*"|'[^']*'|[^\s,;)]+)/gi,
    "$1=[REDACTED]",
  );
  text = text.replace(
    /\b(DATABASE_URL|SESSION_SECRET|ADMIN_PASSWORD|DB_PASSWORD|cs_session|cs_csrf|x-csrf-token|secret|token|authorization)\s*:\s*("[^"]*"|'[^']*'|[^\s,;)]+)/gi,
    "$1: [REDACTED]",
  );

  const dbUrl = process.env.DATABASE_URL?.trim();
  if (dbUrl) {
    text = text.replaceAll(dbUrl, "[REDACTED_DATABASE_URL]");
  }
  for (const key of SECRET_ENV_KEYS) {
    const val = process.env[key];
    if (val && val.length >= 4) {
      text = text.replaceAll(val, "[REDACTED]");
    }
  }
  return text;
}

type RawErrorRecord = Record<string, unknown>;

function asErrorRecord(err: unknown): RawErrorRecord | null {
  if (!err || typeof err !== "object") return null;
  return err as RawErrorRecord;
}

function summarizeErrorNode(err: unknown, depth: number, visited: Set<unknown>): ErrorCauseSummary {
  const rec = asErrorRecord(err);
  const name = typeof rec?.name === "string" && rec.name ? rec.name : err instanceof Error ? err.name : "UnknownError";
  const rawMessage =
    typeof rec?.message === "string"
      ? rec.message
      : err instanceof Error
        ? err.message
        : String(err);
  const summary: ErrorCauseSummary = {
    depth,
    name,
    message: sanitizeErrorMessage(rawMessage),
  };

  if (typeof rec?.code === "string" && rec.code) summary.code = rec.code;
  if (typeof rec?.errno === "number") summary.errno = rec.errno;
  if (typeof rec?.sqlState === "string" && rec.sqlState) summary.sqlState = rec.sqlState;
  if (typeof rec?.sqlMessage === "string" && rec.sqlMessage) summary.sqlMessage = sanitizeErrorMessage(rec.sqlMessage);
  if (typeof rec?.syscall === "string" && rec.syscall) summary.syscall = rec.syscall;
  if (typeof rec?.address === "string" && rec.address) summary.address = rec.address;
  if (typeof rec?.port === "number") summary.port = rec.port;
  if (typeof rec?.fatal === "boolean") summary.fatal = rec.fatal;

  if (Array.isArray(rec?.errors) && depth < 6) {
    const nested: ErrorCauseSummary[] = [];
    for (const item of rec.errors.slice(0, 5)) {
      if (item && typeof item === "object") {
        if (visited.has(item)) continue;
        visited.add(item);
      }
      nested.push(summarizeErrorNode(item, depth + 1, visited));
    }
    if (nested.length > 0) {
      summary.errors = nested;
    }
  }

  return summary;
}

function findPrimaryDbSignal(node: ErrorCauseSummary): ErrorCauseSummary | null {
  if (node.code || node.sqlState || node.sqlMessage || node.errno !== undefined) {
    return node;
  }
  if (node.errors) {
    for (const sub of node.errors) {
      const hit = findPrimaryDbSignal(sub);
      if (hit) return hit;
    }
  }
  return null;
}

/** Extract sanitized error details, MySQL codes/SQLSTATE, and nested cause chains for server logs. */
export function formatErrorDetails(err: unknown): ErrorDiagnosticDetails {
  const visited = new Set<unknown>();
  const chain: ErrorCauseSummary[] = [];

  let current: unknown = err;
  let depth = 0;
  while (current !== undefined && current !== null && depth < 8) {
    if (typeof current === "object") {
      if (visited.has(current)) break;
      visited.add(current);
    }
    const summary = summarizeErrorNode(current, depth, visited);
    chain.push(summary);
    const rec = asErrorRecord(current);
    current = rec?.cause;
    depth++;
  }

  const root = chain[0]!;
  const causes = chain.slice(1);
  // Prefer the deepest cause that carries a MySQL/network code or SQLSTATE.
  let signal: ErrorCauseSummary | null = null;
  for (let i = chain.length - 1; i >= 0; i--) {
    const candidate = findPrimaryDbSignal(chain[i]!);
    if (candidate) {
      signal = candidate;
      break;
    }
  }

  const deepestCause = causes.length > 0 ? causes[causes.length - 1]! : null;
  const fallbackNestedMsg = deepestCause?.errors?.find((e) => e.message)?.message;
  const causeMessage = deepestCause ? (deepestCause.message || fallbackNestedMsg || undefined) : undefined;

  const details: ErrorDiagnosticDetails = {
    error: root.message ? `${root.name}: ${root.message}` : root.name,
    name: root.name,
  };

  if (signal?.code) details.code = signal.code;
  if (signal?.errno !== undefined) details.errno = signal.errno;
  if (signal?.sqlState) details.sqlState = signal.sqlState;
  if (signal?.sqlMessage) details.sqlMessage = signal.sqlMessage;
  if (signal?.syscall) details.syscall = signal.syscall;
  if (signal?.address) details.address = signal.address;
  if (signal?.port !== undefined) details.port = signal.port;
  if (causeMessage) details.causeMessage = causeMessage;
  if (causes.length > 0) details.causes = causes;

  return details;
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

const PROXIED_COVER_HOSTS = new Set([
  "i.postimg.cc",
  "postimg.cc",
  "drive.google.com",
  "lh3.googleusercontent.com",
]);

const AMAZON_SIZE_RE = /(\._(?:AC_)?SL\d+_\.|\._AC_\.)(jpg|jpeg|png|webp)$/i;

/**
 * Shared responsive image URL helper for SSR HTML and preload tags.
 * - Amazon images stay directly on m.media-amazon.com using native _AC_SL{w}_ sizing.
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
        const widths = defaultWidth >= 700 ? [360, 500, 800] : [360, 500];
        return {
          src: makeAmazon(defW),
          srcSet: widths.map((w) => `${makeAmazon(w)} ${w}w`).join(", "),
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
      const makeUnsplash = (w: number) => {
        const copy = new URL(u.toString());
        copy.searchParams.set("w", String(w));
        copy.searchParams.set("auto", "format");
        copy.searchParams.set("fit", "crop");
        copy.searchParams.set("q", "80");
        return `${copy.toString()} ${w}w`;
      };
      return {
        src: url,
        srcSet: [makeUnsplash(480), makeUnsplash(800), makeUnsplash(1200)].join(", "),
        sizes,
      };
    }
  } catch {
    // Return as-is for malformed URLs
  }
  return { src: url };
}

