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
