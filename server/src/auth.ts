import bcrypt from "bcrypt";
import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { adminUsers, sessions } from "./schema.js";
import type { Db } from "./db.js";

export const SESSION_COOKIE = "cs_session";
export const CSRF_COOKIE = "cs_csrf";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}

function sign(value: string): string {
  return `${value}.${crypto.createHmac("sha256", secret()).update(value).digest("hex")}`;
}

function verifySigned(signed: string): string | null {
  const idx = signed.lastIndexOf(".");
  if (idx <= 0) return null;
  const value = signed.slice(0, idx);
  const sig = signed.slice(idx + 1);
  const expected = crypto.createHmac("sha256", secret()).update(value).digest("hex");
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

export function cookieOptions(httpOnly: boolean) {
  return {
    httpOnly,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS,
  };
}

export function setSessionCookie(res: Response, sessionId: string): void {
  res.cookie(SESSION_COOKIE, sign(sessionId), cookieOptions(true));
}

export function setCsrfCookie(res: Response, token: string): void {
  // Double-submit token: readable by JS (not httpOnly) so the admin SPA can
  // send it back in the X-CSRF-Token header; the server compares it with
  // this cookie value. The session cookie stays httpOnly.
  res.cookie(CSRF_COOKIE, token, cookieOptions(false));
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: "/" });
  res.clearCookie(CSRF_COOKIE, { path: "/" });
}

export async function createSession(db: Db, adminId: number): Promise<{ id: string; csrfToken: string }> {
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

/** Resolve the session cookie to an admin. Attaches adminId/adminEmail or leaves unset. */
export async function loadSession(req: AuthedRequest, db: Db): Promise<void> {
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
