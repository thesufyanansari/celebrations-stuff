# Celebrations Stuff — Testing Report (coordinator, 2026-11-11)

Environment: this sandbox — Node v24.22.1, npm 10.9.4, local MariaDB
10.11.14 (MySQL-compatible stand-in; **live MySQL 8 on Hostinger NOT
verified** — no Hostinger access). Test DB: fresh
`celebrations_stuff_test`, user `cs_test` (local only, not shipped).

## 1. Installation & build — PASS

| Check | Command | Result |
|---|---|---|
| `npm install` (root workspaces) | `npm install` | PASS — 196 packages, 0 errors; root + client `package-lock.json` generated |
| Server typecheck | `npx tsc --noEmit -p tsconfig.json` | PASS |
| Full build | `npm run build` | PASS — server `tsc` clean; Vite 78 modules, JS 339.72 kB (104.70 kB gzip), CSS 24.57 kB |
| No Hatch/Bun left | `grep -r hatch / bun:` over final tree | PASS — zero Hatch imports; zero Bun-only APIs; no `file:` dependency |

## 2. Database — PASS (11/11)

| Check | Result |
|---|---|
| `npm run db:migrate` (fresh DB) | PASS — 0001 (5 statements) + 0002 (2 statements) |
| `npm run db:seed` | PASS — articles 6, products 14 |
| Seed re-run (idempotency) | PASS — counts unchanged (6/14) |
| `npm run db:verify` | **ALL 11 CHECKS PASSED**: articles 6 (all published), published 6, featured 1 (id 2, `best-espresso-machine-under-500`), products 14, contact_messages 0, site_settings 1, amazon_tag `celebratio0f9-20`, 0 orphan products, slugs unique, total views 25, admin_users table exists |
| `data/import.sql` | Generated from seed.json; same 6/14/0/1 data as `INSERT ... ON DUPLICATE KEY UPDATE` for phpMyAdmin |

Note: one intermediate `db:verify` run showed total views 27 instead of
25 — that was my own API test traffic incrementing the Espresso article's
views (3→5). Views were reset to the seed values (14/3/0/4/2/2 = 25) and
the final verify passed 11/11.

## 3. Server start & public API — PASS

Server started with `npm start` (also `node dist/server/src/server.js`),
bound `0.0.0.0:3101`, graceful-shutdown handlers present.

| Check | Result |
|---|---|
| `GET /api/health` | 200 `{"ok":true,"status":"ok"}` |
| `GET /api/settings` | 200 — siteName `Celebrations Stuff`, tag `celebratio0f9-20` |
| `GET /api/articles?limit=50` | 200 — 6 articles, newest first; categories 4; popular top-5 by views |
| `GET /api/articles/best-espresso-machine-under-500` | 200 — 3 products, 4 related; views 3→4→5 across two hits (increment works) |
| Missing/draft slug | 404 |
| `GET /sitemap.xml` | 200 — 16 URLs (home + 5 static + 4 categories + 6 articles) |
| `GET /robots.txt` | 200 — allows `/`, disallows `/admin`, `/api/admin`, `/api/auth`, sitemap link |
| `GET /` (homepage) | 200 with `#root` (see bug #6 below — was 404 before the fix) |
| `GET /article/<slug>`, `/category/<name>`, `/about`, `/admin` | 200 each (SPA fallback) |
| Bot (Googlebot UA) on article URL | 200 prerendered HTML with `<title>Best Espresso Machine Under $500 \| Celebrations Stuff</title>` |
| Human UA on article URL | 200 SPA shell (`id="root"`) |
| `GET /api/admin/articles` without login | 401; `POST /api/admin/articles` without login | 401 |

## 4. Auth & admin (curl + cookie jar) — PASS

| Check | Result |
|---|---|
| `GET /api/auth/setup-needed` | 200 `false` (admin exists) |
| Wrong password login | 401 |
| Correct login | 200 — `{authenticated:true, user:{id:1, email}, csrfToken}` + session + `cs_csrf` cookies |
| `GET /api/auth/me` | 200 — `{authenticated:true, user, csrfToken}` |
| `PUT /api/admin/settings` without CSRF | 403 |
| `PUT /api/admin/settings` with `X-CSRF-Token` | 200 |
| Create draft article | 201 `{id:7, slug:"test-article-coordinator-check"}`; draft NOT public (404) |
| Publish (PUT) | 200; article public; featured list = test article + espresso (multiple featured coexist) |
| Add product, non-Amazon URL | 400 |
| Add product, Amazon URL | 201 |
| Contact form, valid | 200; message in admin inbox (1 message) |
| Contact form, bad email | 400 |
| Delete product / article / message | 200 each; seed state restored (final `db:verify` 11/11) |
| Logout, then `GET /api/auth/me` | 200 logout; 401 afterwards |
| Login rate limit (6th bad login → 429) | Verified by backend worker (30/30 curl suite); coordinator re-verified 401 path only |
| `npm run admin:create` | PASS — bcrypt `$2b$12$`, idempotent (create + password update) |
| `npm run prerender` | PASS — 6 snapshots, production canonical `https://celebrationsstuff.com/article/<slug>`, 1 JSON-LD block each |

## 5. Real browser + real API (Playwright, Chromium) — 16/17 effective PASS

| Check | Result |
|---|---|
| Homepage loads, featured espresso, latest articles, category cards | PASS |
| Clean-path article `/article/best-espresso-machine-under-500` opens (pathname→hash boot) | PASS |
| Article shows products + Buy Now, disclosure, sidebar | PASS |
| Category hash page | PASS |
| Admin shows login form; login succeeds; panel shows 6 articles; "Signed in as admin@…" | PASS |
| Settings tab shows amazon tag | PASS (verified via `input[value="celebratio0f9-20"]`; innerText check missed it — input values are not innerText) |
| Logout returns to login | PASS |
| Mobile 390px home + article: zero horizontal overflow | PASS (0px both) |
| Page errors | 3 failed requests, all environmental: Google Fonts + Unsplash seed covers blocked by the sandbox proxy (`ERR_TUNNEL_CONNECTION_FAILED`); fonts fall back to Georgia/system, covers to the typographic placeholder. All first-party requests (API, JS, CSS, logo) succeeded. The `401 /api/auth/me` before login is the auth gate working as designed. |

## 6. Bugs found by coordinator integration testing — all FIXED

1. **AdminGate never passed** — frontend checked `me().authenticated`
   but backend returned only `{admin, csrfToken}`. Fix: backend
   `login`/`me` now also return `{authenticated:true, user:{id,email}}`.
2. **Settings save 404** — frontend PUT `/api/settings`; backend only
   has PUT `/api/admin/settings`. Fix: frontend path corrected.
3. **CSRF never sent** — frontend read cookies `csrf_token` /
   `csrf-token` / `XSRF-TOKEN`; backend sets `cs_csrf`. Fix: frontend
   reads `cs_csrf` first.
4. **Clean URLs opened the homepage** — sitemap uses `/article/<slug>`
   but the SPA routes by hash only. Fix: `main.tsx` translates clean
   paths to hash views on boot.
5. **Prerender wrote to the wrong folder** — `../client/dist/prerender`
   resolved one level too high, so the server never found the snapshots.
   Fix: snapshots now live in app-root `prerender/` (shipped in the ZIP,
   never wiped by `vite build`); server checks it first, then
   `client/dist/prerender`.
6. **Homepage `/` returned 404 JSON** — Express 5 `/*splat` does not
   match the bare root path and static serving had `index:false`. Fix:
   explicit `GET /` route serving `index.html`.
7. **Error messages swallowed** — frontend parsed `{error: string}`
   only; backend sends `{error:{code,message}}`. Fix: frontend parses
   the object form too.

## 7. NOT verified (needs Hostinger / real deployment)

- Live MySQL 8 on Hostinger (tested on MariaDB 10.11.14 only);
  Hostinger migrate + seed + `admin:create` run; Hostinger Node app
  startup, env vars, `PORT` injection, static serving, SPA fallback.
- Real Google Fonts / AdSense loads (sandbox proxy blocks them).
- `drizzle-kit generate` (migrations are hand-written SQL run by
  `db-migrate.ts`).
- Contact (10/hour) and global (300/15 min) rate limiters live (only
  the login limiter was exercised live); admin-create <12-char guard
  live.
- `npm ci` on Hostinger (only `npm install` was run locally).
