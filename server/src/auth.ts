import bcrypt from "bcrypt";
import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { eq, lt } from "drizzle-orm";
import { adminUsers, sessions } from "./schema.js";
import type { Db } from "./db.js";

export const SESSION_COOKIE = "cs_session";
export const CSRF_COOKIE = "cs_csrf";

/** Persistent session TTL: 30 days */
export const SESSION_TTL_DAYS = 30;
export const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000; // 30 days = 2,592,000,000 ms

/** Rolling renewal window: if an active session has less than 15 days left, roll it forward by 30 days */
export const SESSION_ROLLING_RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000; // 15 days

let cachedDevSecret: string | null = null;

/**
 * Returns the session signing secret.
 * IN PRODUCTION: SESSION_SECRET is strictly mandatory and must be at least 32 characters long.
 * No ephemeral fallback secret or local fallback file is used in production.
 * In development/test mode only: falls back to a deterministic dev secret if unset.
 */
export function getSessionSecret(): string {
  const isProd = process.env.NODE_ENV === "production";
  const envSecret = process.env.SESSION_SECRET?.trim();

  if (isProd) {
    if (!envSecret || envSecret.length < 32) {
      throw new Error(
        "SESSION_SECRET environment variable is mandatory in production and must be at least 32 characters long.",
      );
    }
    return envSecret;
  }

  // Non-production development/testing fallback
  if (envSecret && envSecret.length >= 32) {
    return envSecret;
  }

  if (cachedDevSecret) return cachedDevSecret;
  cachedDevSecret = "dev-only-local-secret-do-not-use-in-production-1234567890";
  return cachedDevSecret;
}

function sign(value: string): string {
  return `${value}.${crypto.createHmac("sha256", getSessionSecret()).update(value).digest("hex")}`;
}

export function verifySigned(signed: string): string | null {
  const idx = signed.lastIndexOf(".");
  if (idx <= 0) return null;
  const value = signed.slice(0, idx);
  const sig = signed.slice(idx + 1);
  const expected = crypto.createHmac("sha256", getSessionSecret()).update(value).digest("hex");
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  } catch {
    return null;
  }
  return value;
}

export function newCsrfToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function cookieOptions(httpOnly: boolean, req?: Request) {
  const isProd = process.env.NODE_ENV === "production";
  const isSecure =
    isProd ||
    Boolean(req?.secure) ||
    req?.protocol === "https" ||
    req?.headers["x-forwarded-proto"] === "https";

  return {
    httpOnly,
    sameSite: "lax" as const,
    secure: isSecure,
    path: "/",
    maxAge: SESSION_TTL_MS,
  };
}

export function setSessionCookie(res: Response, sessionId: string, req?: Request): void {
  res.cookie(SESSION_COOKIE, sign(sessionId), cookieOptions(true, req));
}

export function setCsrfCookie(res: Response, token: string, req?: Request): void {
  // Double-submit token: readable by JS (not httpOnly) so the admin SPA can
  // send it back in the X-CSRF-Token header; the server compares it with
  // this cookie value. The session cookie stays httpOnly.
  res.cookie(CSRF_COOKIE, token, cookieOptions(false, req));
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: "/", httpOnly: true, sameSite: "lax" });
  res.clearCookie(CSRF_COOKIE, { path: "/", httpOnly: false, sameSite: "lax" });
}

export async function createSession(db: Db, adminId: number): Promise<{ id: string; csrfToken: string }> {
  // Prune expired sessions in the background
  try {
    await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  } catch {
    // Non-fatal
  }

  const id = crypto.randomBytes(32).toString("hex");
  const now = new Date();
  await db.insert(sessions).values({
    id,
    adminId,
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
    createdAt: now,
  });
  return { id, csrfToken: newCsrfToken() };
}

export type AuthedRequest = Request & { adminId?: number; adminEmail?: string };

/**
 * Resolve the session cookie to an admin. Attaches adminId/adminEmail or leaves unset.
 * Also performs rolling session renewal when active and nearing the renewal threshold.
 */
export async function loadSession(req: AuthedRequest, res: Response | undefined, db: Db): Promise<void> {
  const signed = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (!signed) return;
  const id = verifySigned(signed);
  if (!id) return;
  const rows = await db.select().from(sessions).where(eq(sessions.id, id)).limit(1);
  const sess = rows[0];
  if (!sess || sess.expiresAt.getTime() < Date.now()) {
    if (sess) await db.delete(sessions).where(eq(sessions.id, id));
    return;
  }
  const admins = await db.select().from(adminUsers).where(eq(adminUsers.id, sess.adminId)).limit(1);
  if (!admins[0]) return;
  req.adminId = admins[0].id;
  req.adminEmail = admins[0].email;

  // Rolling renewal: if session has less than 15 days remaining, extend expiration by 30 days
  const msRemaining = sess.expiresAt.getTime() - Date.now();
  if (msRemaining < SESSION_ROLLING_RENEW_THRESHOLD_MS && res && !res.headersSent) {
    try {
      const newExpiresAt = new Date(Date.now() + SESSION_TTL_MS);
      await db.update(sessions).set({ expiresAt: newExpiresAt }).where(eq(sessions.id, id));
      setSessionCookie(res, id, req);
    } catch {
      // Non-fatal rolling renewal failure
    }
  }
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.adminId) {
    res.status(401).json({ error: { code: "unauthorized", message: "Login required" } });
    return;
  }
  next();
}

/**
 * CSRF double-submit check for state-changing admin requests.
 * The client sends the token from the `cs_csrf` cookie in the
 * X-CSRF-Token header; the server requires header === cookie.
 * GET/HEAD/OPTIONS are exempt. Login is exempt (no session yet) — it is
 * rate-limited instead and issues the token.
 */
export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  const cookie = req.cookies?.[CSRF_COOKIE] as string | undefined;
  const header = req.get("x-csrf-token");
  if (!cookie || !header || header !== cookie) {
    res.status(403).json({ error: { code: "csrf", message: "Missing or invalid CSRF token" } });
    return;
  }
  next();
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}
