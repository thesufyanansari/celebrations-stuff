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
