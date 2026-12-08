import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import type { Request, Response as ExpressResponse } from "express";
import { log } from "./lib.js";

const ALLOWED_MEDIA_HOSTS = new Set([
  "i.postimg.cc",
  "postimg.cc",
  "drive.google.com",
  "lh3.googleusercontent.com",
]);

const VALID_WIDTHS = [160, 480, 640, 800, 1200] as const;
type AllowedWidth = (typeof VALID_WIDTHS)[number];

const CACHE_DIR = path.join(os.tmpdir(), "cs-media-cache");
const MEM_CACHE_MAX = 64;
const memCache = new Map<string, { buf: Buffer; contentType: string; etag: string }>();
const inFlight = new Map<string, Promise<{ buf: Buffer; contentType: string; etag: string } | null>>();

interface SharpPipeline {
  rotate(): SharpPipeline;
  resize(opts: { width: number; withoutEnlargement?: boolean }): SharpPipeline;
  webp(opts: { quality: number }): SharpPipeline;
  toBuffer(): Promise<Buffer>;
}

type SharpFactory = (input: Buffer) => SharpPipeline;

let sharpPromise: Promise<SharpFactory | null> | null = null;
async function loadSharp(): Promise<SharpFactory | null> {
  if (!sharpPromise) {
    const sharpModuleName = "sharp";
    sharpPromise = (import(sharpModuleName) as Promise<{ default?: SharpFactory }>)
      .then((m) => (m.default ?? (m as unknown)) as SharpFactory)
      .catch(() => null);
  }
  return sharpPromise;
}

// Concurrency semaphore so upstream hosts (especially Postimg) are never flooded by burst fetches.
const MAX_CONCURRENT_FETCHES = 3;
let activeFetches = 0;
const waitQueue: Array<() => void> = [];

async function withUpstreamSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeFetches >= MAX_CONCURRENT_FETCHES) {
    await new Promise<void>((resolve) => waitQueue.push(resolve));
  }
  activeFetches++;
  try {
    return await fn();
  } finally {
    activeFetches--;
    const next = waitQueue.shift();
    if (next) next();
  }
}

function normalizeWidth(raw: unknown): AllowedWidth {
  const n = typeof raw === "string" ? Number.parseInt(raw, 10) : 800;
  if (!Number.isFinite(n) || n <= 0) return 800;
  for (const w of VALID_WIDTHS) {
    if (n <= w) return w;
  }
  return 1200;
}

function validateAndResolveUpstreamUrl(rawUrl: string, width: AllowedWidth): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_MEDIA_HOSTS.has(host)) return null;

  // Rewrite Google Drive thumbnail URL directly to lh3.googleusercontent.com to avoid 1.5s redirect roundtrip.
  if (host === "drive.google.com" && parsed.pathname === "/thumbnail") {
    const id = parsed.searchParams.get("id");
    if (id && /^[A-Za-z0-9_-]+$/.test(id)) {
      return new URL(`https://lh3.googleusercontent.com/d/${id}=w${width}`);
    }
  }
  return parsed;
}

function cacheKeyHash(url: string, width: AllowedWidth): string {
  return crypto.createHash("sha256").update(`${url}|${width}|webp-v2`).digest("hex").slice(0, 32);
}

function putMemCache(key: string, val: { buf: Buffer; contentType: string; etag: string }) {
  if (memCache.has(key)) memCache.delete(key);
  while (memCache.size >= MEM_CACHE_MAX) {
    const oldest = memCache.keys().next().value;
    if (oldest === undefined) break;
    memCache.delete(oldest);
  }
  memCache.set(key, val);
}

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MEDIA_HTTPS_AGENT = new https.Agent({ keepAlive: true, maxSockets: 6 });
const preferredHostIp = new Map<string, string>();

function isAllowedUpstreamHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return ALLOWED_MEDIA_HOSTS.has(host) || host.endsWith(".googleusercontent.com") || host.endsWith(".postimg.cc");
}

function isPublicIpAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4) return false;
    const [a, b] = parts as [number, number, number, number];
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a >= 224) return false;
    return true;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === "::1" || norm === "::") return false;
    if (norm.startsWith("fc") || norm.startsWith("fd") || norm.startsWith("fe80:")) return false;
    return true;
  }
  return false;
}

async function resolveCandidateIps(hostname: string): Promise<string[]> {
  try {
    const records = await dns.lookup(hostname, { all: true });
    const publicIps = [...new Set(records.map((r) => r.address).filter(isPublicIpAddress))];
    // Prefer IPv4 first on mixed dual-stack hosts, then sort preferred healthy IP to front.
    const ipv4 = publicIps.filter((ip) => net.isIPv4(ip));
    const ipv6 = publicIps.filter((ip) => net.isIPv6(ip));
    const ordered = [...ipv4, ...ipv6];
    const preferred = preferredHostIp.get(hostname);
    if (preferred && ordered.includes(preferred)) {
      return [preferred, ...ordered.filter((ip) => ip !== preferred)];
    }
    return ordered;
  } catch {
    return [];
  }
}

function fetchAllowedImageIpOnce(
  parsed: URL,
  ip: string | undefined,
  timeoutMs: number,
  redirectsRemaining: number,
): Promise<{ status: number; contentType: string; buf: Buffer } | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: { status: number; contentType: string; buf: Buffer } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };

    const req = https.get(
      {
        host: ip || parsed.hostname,
        port: parsed.port ? Number(parsed.port) : 443,
        servername: parsed.hostname,
        path: `${parsed.pathname}${parsed.search}`,
        agent: MEDIA_HTTPS_AGENT,
        headers: {
          Host: parsed.host,
          Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location && redirectsRemaining > 0) {
          res.resume();
          try {
            const nextUrl = new URL(res.headers.location, parsed).toString();
            void fetchAllowedImageWithHostRotation(nextUrl, timeoutMs, redirectsRemaining - 1).then(finish);
          } catch {
            finish(null);
          }
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          finish({ status, contentType: "", buf: Buffer.alloc(0) });
          return;
        }
        const contentType = String(res.headers["content-type"] || "").split(";")[0]?.trim().toLowerCase() || "";
        if (!contentType.startsWith("image/")) {
          res.resume();
          finish(null);
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total > MAX_IMAGE_BYTES) {
            req.destroy();
            finish(null);
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          const buf = Buffer.concat(chunks, total);
          if (buf.byteLength > 0) {
            if (ip) preferredHostIp.set(parsed.hostname, ip);
            finish({ status, contentType, buf });
          } else {
            finish(null);
          }
        });
        res.on("error", () => finish(null));
      },
    );

    const timer = setTimeout(() => {
      req.destroy();
      finish(null);
    }, timeoutMs);

    req.on("error", () => finish(null));
  });
}

async function fetchAllowedImageWithHostRotation(
  targetUrl: string,
  perAttemptTimeoutMs = 3500,
  redirectsRemaining = 5,
): Promise<{ status: number; contentType: string; buf: Buffer } | null> {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !isAllowedUpstreamHost(parsed.hostname)) {
    return null;
  }

  const ips = await resolveCandidateIps(parsed.hostname);
  const candidates: Array<string | undefined> = ips.length > 0 ? ips.slice(0, 4) : [undefined, undefined];

  for (const ip of candidates) {
    const res = await fetchAllowedImageIpOnce(parsed, ip, perAttemptTimeoutMs, redirectsRemaining);
    if (!res) {
      if (ip && preferredHostIp.get(parsed.hostname) === ip) {
        preferredHostIp.delete(parsed.hostname);
      }
      continue;
    }
    if (res.status >= 200 && res.status < 300) {
      return res;
    }
    if (res.status < 500) {
      return null;
    }
  }
  return null;
}

async function fetchAndProcessImage(
  rawUrl: string,
  upstreamUrl: URL,
  width: AllowedWidth,
  key: string,
): Promise<{ buf: Buffer; contentType: string; etag: string } | null> {
  const diskDataPath = path.join(CACHE_DIR, `${key}.bin`);
  const diskMetaPath = path.join(CACHE_DIR, `${key}.json`);

  // Check disk cache
  try {
    if (fs.existsSync(diskDataPath) && fs.existsSync(diskMetaPath)) {
      const meta = JSON.parse(fs.readFileSync(diskMetaPath, "utf8")) as { contentType: string; etag: string };
      const buf = fs.readFileSync(diskDataPath);
      if (buf.byteLength > 0 && meta.contentType) {
        const entry = { buf, contentType: meta.contentType, etag: meta.etag };
        putMemCache(key, entry);
        return entry;
      }
    }
  } catch {
    // Ignore disk cache read errors
  }

  return withUpstreamSlot(async () => {
    const fetched = await fetchAllowedImageWithHostRotation(upstreamUrl.toString(), 3500, 5);
    if (!fetched) {
      log("warn", "media proxy upstream failed across all endpoints", { url: upstreamUrl.toString() });
      return null;
    }

    const rawBuf = fetched.buf;
    const upstreamType = fetched.contentType;
    let finalBuf = rawBuf;
    let finalType = upstreamType;

    const sharpFn = await loadSharp();
    if (sharpFn) {
      try {
        finalBuf = await sharpFn(rawBuf)
          .rotate()
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: width <= 240 ? 68 : width <= 640 ? 70 : 72 })
          .toBuffer();
        finalType = "image/webp";
      } catch {
        // Fall back to raw buffer if sharp cannot decode a specific image format
        finalBuf = rawBuf;
        finalType = upstreamType;
      }
    }

    const etag = `"${crypto.createHash("sha1").update(finalBuf).digest("hex").slice(0, 16)}"`;
    const entry = { buf: finalBuf, contentType: finalType, etag };
    putMemCache(key, entry);

    // Best-effort persist to disk cache
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(diskDataPath, finalBuf);
      fs.writeFileSync(diskMetaPath, JSON.stringify({ contentType: finalType, etag, source: rawUrl }));
    } catch {
      // Non-fatal
    }

    return entry;
  });
}

export async function handleMediaImage(req: Request, res: ExpressResponse): Promise<void> {
  const rawUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
  if (!rawUrl) {
    res.status(400).json({ error: { code: "bad_request", message: "Missing url parameter" } });
    return;
  }

  const width = normalizeWidth(req.query.w);
  const upstreamUrl = validateAndResolveUpstreamUrl(rawUrl, width);
  if (!upstreamUrl) {
    res.status(403).json({ error: { code: "forbidden", message: "Image host not allowlisted" } });
    return;
  }

  const key = cacheKeyHash(rawUrl, width);
  const memHit = memCache.get(key);
  if (memHit) {
    if (req.headers["if-none-match"] === memHit.etag) {
      res.status(304).end();
      return;
    }
    res.setHeader("Content-Type", memHit.contentType);
    res.setHeader("Cache-Control", "public, max-age=2592000, stale-while-revalidate=604800");
    res.setHeader("ETag", memHit.etag);
    res.setHeader("X-Media-Cache", "HIT");
    res.send(memHit.buf);
    return;
  }

  let promise = inFlight.get(key);
  if (!promise) {
    promise = fetchAndProcessImage(rawUrl, upstreamUrl, width, key).finally(() => {
      inFlight.delete(key);
    });
    inFlight.set(key, promise);
  }

  try {
    const result = await promise;
    if (!result) {
      res.setHeader("Cache-Control", "no-store");
      res.status(502).end();
      return;
    }
    if (req.headers["if-none-match"] === result.etag) {
      res.status(304).end();
      return;
    }
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Cache-Control", "public, max-age=2592000, stale-while-revalidate=604800");
    res.setHeader("ETag", result.etag);
    res.setHeader("X-Media-Cache", "MISS");
    res.send(result.buf);
  } catch (err) {
    log("warn", "media proxy error", { url: rawUrl, error: String(err) });
    res.setHeader("Cache-Control", "no-store");
    res.status(502).end();
  }
}
