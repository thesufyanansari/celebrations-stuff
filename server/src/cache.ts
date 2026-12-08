import type { Request } from "express";

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

class BoundedTtlCache<T> {
  private map = new Map<string, CacheEntry<T>>();
  constructor(
    private readonly maxEntries: number,
    private readonly defaultTtlMs: number,
  ) {}

  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    // Refresh LRU order
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    if (this.map.has(key)) this.map.delete(key);
    while (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      this.map.delete(oldestKey);
    }
    this.map.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  clear(): void {
    this.map.clear();
  }

  size(): number {
    return this.map.size;
  }
}

export interface CachedHtmlPage {
  status: number;
  html: string;
  headers?: Record<string, string>;
}

const FIVE_MIN_MS = 5 * 60 * 1000;
const htmlCache = new BoundedTtlCache<CachedHtmlPage>(300, FIVE_MIN_MS);
const apiCache = new BoundedTtlCache<unknown>(300, FIVE_MIN_MS);

/** Clear all public HTML & API caches whenever articles, products, or settings change. */
export function invalidatePublicCache(): void {
  htmlCache.clear();
  apiCache.clear();
}

export function getPublicCacheStats() {
  return { htmlEntries: htmlCache.size(), apiEntries: apiCache.size() };
}

export function isRequestCacheablePublic(req: Request): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  if (req.cookies?.cs_session) return false;
  if (req.path.startsWith("/admin") || req.path.startsWith("/api/admin") || req.path.startsWith("/api/auth")) {
    return false;
  }
  return true;
}

/**
 * Normalize SSR cache keys so tracking parameters (utm_*, fbclid, epik, etc.)
 * do not fragment the cache while functional pagination/filter/search parameters
 * remain distinct.
 */
export function normalizeSsrCacheKey(req: Request): string | null {
  const pathname = req.path;
  if (pathname === "/") return "ssr:/";

  if (pathname === "/blog/") {
    if (req.query.page !== undefined) {
      if (typeof req.query.page !== "string" || !/^[1-9]\d*$/.test(req.query.page.trim()) || req.query.page === "1") {
        return null;
      }
    }
    const page = typeof req.query.page === "string" ? Number.parseInt(req.query.page.trim(), 10) : 1;
    const cat = typeof req.query.category === "string" ? req.query.category.trim().toLowerCase() : "";
    return `ssr:/blog/?p=${page}&c=${encodeURIComponent(cat)}`;
  }

  if (/^\/category\/[^/]+\/$/.test(pathname)) {
    if (req.query.page !== undefined) {
      if (typeof req.query.page !== "string" || !/^[1-9]\d*$/.test(req.query.page.trim()) || req.query.page === "1") {
        return null;
      }
    }
    const page = typeof req.query.page === "string" ? Number.parseInt(req.query.page.trim(), 10) : 1;
    return `ssr:${pathname}?p=${page}`;
  }

  if (/^\/blog\/[^/]+\/$/.test(pathname)) {
    return `ssr:${pathname}`;
  }

  if (pathname === "/search/") {
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
    if (q.length > 80) return null;
    return `ssr:/search/?q=${encodeURIComponent(q)}`;
  }

  if (
    pathname === "/about/" ||
    pathname === "/contact/" ||
    pathname === "/affiliate-disclosure/" ||
    pathname === "/privacy-policy/" ||
    pathname === "/terms-and-conditions/" ||
    pathname === "/disclaimer/"
  ) {
    return `ssr:${pathname}`;
  }

  return null;
}

export function getCachedHtml(key: string): CachedHtmlPage | undefined {
  return htmlCache.get(key);
}

export function setCachedHtml(key: string, value: CachedHtmlPage, ttlMs = FIVE_MIN_MS): void {
  htmlCache.set(key, value, ttlMs);
}

export async function getOrComputeApi<T>(key: string, fn: () => Promise<T>, ttlMs = FIVE_MIN_MS): Promise<T> {
  const hit = apiCache.get(key) as T | undefined;
  if (hit !== undefined) return hit;
  const val = await fn();
  apiCache.set(key, val, ttlMs);
  return val;
}
