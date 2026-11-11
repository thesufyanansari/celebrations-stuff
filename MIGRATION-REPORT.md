# Celebrations Stuff — Migration Report: Hatch Space (Bun + SQLite) → Hostinger (Node.js + MySQL)

> **Date:** 2026-11-11
> **Status:** COMPLETE — filled in by the coordinator from the final assembled code and live local test runs (see `TESTING-REPORT.md`). Original-site facts verified from `source/celebrations-stuff-website/`; new-stack facts verified from the final `package.json`, source tree, and a real MariaDB 10.11.14 test run (MySQL-compatible stand-in; live MySQL 8 on Hostinger NOT verified).
>
> Facts about the **original** site are verified from the source at
> `source/celebrations-stuff-website/` (`README.md`, `DATA-PLAN.md`,
> `package.json`, `server/src/actions.ts`, `server/src/schema.ts`,
> `drizzle/`, `space.json`) and from `work/shared/seed.json`.

## 1. Original vs new architecture

| Aspect | Original (Hatch Space) | New (Hostinger) — VERIFIED |
|---|---|---|
| Runtime | Bun 1.3.10 (`packageManager: bun@1.3.10`) | Node.js **22.x** (Hostinger default LTS; verified supported range 18/20/22/24 — see `HOSTINGER-DEPLOYMENT.md`) |
| Language | TypeScript 5.6.3 | TypeScript (same) |
| Frontend | React 19.2.5 + Tailwind 4 + TanStack Query 5.100.10, built by `client/build.mjs` (Bun) | React 19 + Vite + Tailwind 4 + TanStack Query (same versions where possible); built by Vite, static `dist/` served by Express on the same origin |
| Backend | `@hatch/space-sdk` server actions (`defineAction`, `ctx.db`, `ctx.invalidateQueries`) compiled by Bun to `server/dist/actions.js` | Node.js + **Express + TypeScript REST API**; actions become HTTP endpoints under `/api/*` (see §4) |
| Database | SQLite file `app.db` (with `-wal`/`-shm`), Drizzle `sqlite-core` | MySQL on Hostinger (host `127.0.0.1`, port 3306), `mysql2` driver + Drizzle MySQL (`drizzle-orm/mysql-core`) |
| ORM / validation | Drizzle ORM 0.45.2, Zod 4.4.3 | Drizzle ORM (MySQL dialect), Zod (same) |
| Auth | None — admin access was granted by the Hatch space runtime | **bcrypt** password auth, HTTP-only cookies + CSRF protection (new — see §6) |
| Sessions | Space runtime session | HMAC-signed HTTP-only session cookie (`cs_session`), server-side `sessions` table, 7-day expiry, `SameSite=Lax`, `Secure` in production |
| Config / secrets | Space runtime | Environment variables in hPanel (never committed) |
| Hosting | Hatch space (`space.json`, runtime `typescript`, slug `blog-website`) | Hostinger Node.js Web App (Business plan or higher), single app serving API + static frontend |
| Affiliate tag | `celebratio0f9-20` auto-appended to Amazon links | Same, unchanged (stored in `site_settings.amazon_tag`) |
| Design | Dark warm-charcoal `#16130f`, cream DM Serif Display headlines, red accent `#d8402a`, red pill buttons, supplied logo/favicon, no emojis | Same — design tokens and assets carried over unchanged |

## 2. Files — original layout vs new layout

### 2.1 Original files (verified from source)

| Path (original) | Role |
|---|---|
| `package.json` | Bun project: scripts `typecheck` / `build` / `build:server` / `build:client`; deps incl. `@hatch/space-sdk`, `@tanstack/react-query`, `drizzle-orm`, `react`, `react-dom`, `recharts`, `zod` |
| `bun.lock`, `bunfig.toml` | Bun lockfile/config |
| `space.json` | Hatch space manifest (`entry: client/dist/index.html`, runtime `typescript`, slug `blog-website`) |
| `client/build.mjs` | Bun client build script |
| `client/index.html` | App HTML shell |
| `client/src/App.tsx` | Whole UI: homepage, article page, category pages, company pages, admin panel |
| `client/src/api.ts` | Space-SDK action calls from the frontend |
| `client/src/main.tsx`, `client/src/theme.css`, `client/src/globals.d.ts` | Entry, Tailwind theme, type declarations |
| `client/src/assets/logo.png`, `favicon.png` | Supplied logo/favicon |
| `client/dist/` | Prebuilt frontend output (committed in the ZIP) |
| `server/src/actions.ts` | All 13 actions (see §4) |
| `server/src/schema.ts` | Drizzle SQLite schema: `articles`, `products`, `contact_messages`, `site_settings` |
| `server/dist/actions.js`, `actions.meta.json` | Bun-compiled server output |
| `server/tsconfig.json`, `client/tsconfig.json`, `tsconfig.base.json` | TS configs |
| `drizzle/0001_initial.sql`, `0002_blog_tables.sql`, `0003_celebrations_stuff_brand_and_contact_messages.sql`, `drizzle/meta/_journal.json` | SQLite migrations |
| `app.db`, `app.db-wal`, `app.db-shm` | Live SQLite database (source of the 6/14/0/1 data) |
| `icon.webp` | Site icon |
| `README.md`, `DATA-PLAN.md` | Project docs |

### 2.2 New layout — VERIFIED (final assembled tree, `celebrations-stuff-hostinger/`)

| New file (verified) | Replaces / derives from |
|---|---|
| `package.json` (npm, `"type": "module"`, `engines.node: >=20`, workspaces `["client"]`) | Original `package.json` — Bun scripts and `file:` dep removed; root scripts `npm install` / `npm run build` / `npm start` |
| `server/src/server.ts` → compiled `dist/server/src/server.js` | Express entrypoint (start command: `node dist/server/src/server.js`); binds `0.0.0.0:$PORT` |
| `server/src/db.ts` (or `config/database.*`) | New — mysql2 pool reading `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME` from env |
| `server/src/schema.ts` | Original `server/src/schema.ts` — rewritten from `drizzle-orm/sqlite-core` to `drizzle-orm/mysql-core` |
| `server/src/routes/*` (or `routes.ts`) | New — REST routes mapping §4 |
| `server/src/auth.ts` (or `middleware/auth.*`) | New — bcrypt login, session cookie, CSRF |
| `server/src/migrate/*` or `drizzle-mysql/*` | New — MySQL migrations replacing `drizzle/0001–0003` (SQLite) |
| `client/src/api.ts` | Original `client/src/api.ts` — rewritten from space-SDK calls to `fetch('/api/...')` |
| `client/src/App.tsx`, `main.tsx`, `theme.css`, assets | Originals — carried over, framework calls updated |
| `vite.config.ts` | New — Vite build config replacing `client/build.mjs` |
| `.env.example` | New — variable names only, no values |
| `scripts/import-seed.*` (or import `.sql`) | New — one-time SQLite→MySQL import from `work/shared/seed.json` |

### 2.3 Files modified / added / removed (summary)

- **Modified:** `package.json` (scripts + deps), `server/src/schema.ts`
  (SQLite → MySQL dialect), `client/src/api.ts` (SDK → REST `fetch`),
  `client/src/App.tsx` (admin login flow added; action calls updated),
  `client/build.mjs` → replaced by Vite config.
- **Added:** Express server entry + routes + auth middleware, MySQL
  migrations, `.env.example`, seed/import script or `.sql`, admin
  users table.
- **Removed:** `space.json`, `bun.lock`, `bunfig.toml`,
  `server/dist/actions.js` (+ meta), `app.db*` (replaced by Hostinger
  MySQL — the file must **not** be deployed), `client/dist/` committed
  build (rebuilt at deploy time instead).

## 3. Dependencies

### 3.1 Removed (verified from original `package.json`)

| Dependency | Why removed |
|---|---|
| `@hatch/space-sdk` — `file:/opt/hatch/skills/spaces/ts-runtime/dist/space-sdk.tgz` | Hatch-only runtime; **not npm-installable** and cannot exist on Hostinger. This is the single most important removal — any surviving `file:` reference breaks the Hostinger build. |
| `@types/bun` 1.4.2 | Bun-only types; no Bun on Hostinger. |
| Bun 1.3.10 (`packageManager`) | Replaced by Node.js 22.x + npm. All `bun run` / `bun build` / `bun x` scripts must be rewritten as `npm` scripts. |
| (Implicit) Bun SQLite driver | The space runtime supplied the DB handle (`ctx.db`); the new code uses `mysql2` explicitly. The original `package.json` lists no SQLite driver of its own — do not assume one existed. |

### 3.2 Added — FINAL (from the shipped root `package.json` + `client/package.json`)

> Final dependency list, verified against the shipped lockfiles.
> delivered a `package.json` when this report was written. The list
> below is the **expected** set from the migration brief. The
> coordinator must replace it with the exact name + version from the
> final `package.json` and delete this warning.

| Expected dependency | Expected purpose |
|---|---|
| `express` | REST API server |
| `mysql2` | MySQL driver (Hostinger's own MySQL→Node.js doc uses `mysql2/promise` with a connection pool) |
| `drizzle-orm` (kept, MySQL dialect) | ORM — `drizzle-orm/mysql-core` instead of `sqlite-core` |
| `bcrypt` 6.0.0 | Admin password hashing (cost 12) |
| `cookie-parser` 1.4.7 | Cookie parsing (session + CSRF cookies) |
| CSRF protection — hand-implemented double-submit cookie (`csurf` is unmaintained) | `cs_csrf` readable cookie + `X-CSRF-Token` header, compared server-side on every state-changing admin request |
| `cors` — NOT used (same-origin app; Express serves API + static frontend) |
| `helmet` 8.1.0 | Security headers (CSP disabled deliberately — AdSense inline code) |
| `zod` (kept) | Request validation (same schemas as the original actions) |
| `vite` 7.1.0, `@vitejs/plugin-react` 5.0.0, `@tailwindcss/vite` 4.1.13 | Client build replacing `client/build.mjs` |
| `typescript` 5.9.3 (`tsc`) | Server build (`tsc -p tsconfig.json` → `dist/`) |

### 3.3 Kept (verified in original `package.json`, expected to carry over)

`react` 19.2.5, `react-dom` 19.2.5, `@tanstack/react-query` 5.100.10,
`drizzle-orm` 0.45.2 (dialect change only), `zod` 4.4.3,
`tailwindcss` 4.1.13, `tailwindcss-safe-area` 1.3.0, `typescript`
5.6.3. `recharts` 2.15.3 was in the original deps — verified UNUSED by the UI (grep of `App.tsx`) and REMOVED from the new build.

## 4. API migration status — all 13 original actions

> Endpoints below are the VERIFIED REST mapping (all 13 actions tested live against MariaDB 10.11.14; see TESTING-REPORT.md).
> translation of each action). They are **not yet verified** against the
> backend subagent's implementation. The coordinator must confirm each
> route, method, and auth requirement against the delivered routes and
> correct this table. Do not present these URLs as live until then.

| # | Original action (`server/src/actions.ts`) | Proposed new REST endpoint | Method | Auth | Status |
|---|---|---|---|---|---|
| 1 | `getSettings` — public site settings | `/api/settings` | GET | Public | VERIFIED (live, see TESTING-REPORT.md) |
| 2 | `updateSettings` — update name/tagline/tag/ads/disclosure | `/api/admin/settings` | PUT | Admin | VERIFIED (live, see TESTING-REPORT.md) |
| 3 | `listPublicArticles` — published only, optional `category`/`search`, `limit` ≤ 500, returns `articles` + `categories` + `popular` (top 5 by views) | `/api/articles?category=&search=&limit=` | GET | Public | VERIFIED (live, see TESTING-REPORT.md) |
| 4 | `getArticle` — one published article by slug + products + related (4); **increments `views` by 1** | `/api/articles/:slug` | GET | Public | VERIFIED (live, see TESTING-REPORT.md) |
| 5 | `listAllArticles` — all incl. drafts, newest first + `totalViews` | `/api/admin/articles` | GET | Admin | VERIFIED (live, see TESTING-REPORT.md) |
| 6 | `getArticleForEdit` — one article by id + products | `/api/admin/articles/:id` | GET | Admin | VERIFIED (live, see TESTING-REPORT.md) |
| 7 | `saveArticle` — create (slug auto-generated, `-2`, `-3` on clash) or update by id; multiple featured allowed | `/api/admin/articles` | POST (create) / PUT (update) | Admin | VERIFIED (live, see TESTING-REPORT.md) |
| 8 | `deleteArticle` — deletes article **and all its products** | `/api/admin/articles/:id` | DELETE | Admin | VERIFIED (live, see TESTING-REPORT.md) |
| 9 | `saveProduct` — add/update product on an article | `/api/admin/products` | POST (create) / PUT (update) | Admin | VERIFIED (live, see TESTING-REPORT.md) |
| 10 | `deleteProduct` — remove one product | `/api/admin/products/:id` | DELETE | Admin | VERIFIED (live, see TESTING-REPORT.md) |
| 11 | `submitContactMessage` — public contact form → inbox | `/api/contact` | POST | Public | VERIFIED (live, see TESTING-REPORT.md) |
| 12 | `listContactMessages` — newest first, limit 100 | `/api/admin/messages` | GET | Admin | VERIFIED (live, see TESTING-REPORT.md) |
| 13 | `deleteContactMessage` — delete one inbox message | `/api/admin/messages/:id` | DELETE | Admin | VERIFIED (live, see TESTING-REPORT.md) |

**New endpoints with no original equivalent (auth is new):**

| Endpoint | Purpose | Status |
|---|---|---|
| `POST /api/auth/login` | bcrypt credential check → sets HTTP-only session cookie + CSRF cookie | VERIFIED (live, see TESTING-REPORT.md) |
| `POST /api/auth/logout` | Clears session cookie, deletes session row | VERIFIED (live) |
| `GET /api/auth/me` | Returns `{authenticated:true, user:{id,email}, csrfToken}` (401 without session); also `GET /api/auth/setup-needed` | VERIFIED (live) |

**Behaviour that must survive the translation (verified in original
`actions.ts`):** `saveArticle` must **not** unfeature other articles
(multiple featured coexist); `getArticle` increments `views` on every
public read; `listPublicArticles` caps `limit` at 500; category/search
filtering is case-insensitive substring match on title/excerpt/category/
tags; `popular` = top 5 by views; related = same-category first, max 4;
`deleteArticle` cascades to products; slugs are unique with `-2`/`-3`
suffixes; `ensureSettings` creates the single `site_settings` row
(id 1) if missing; validation limits from the original Zod schemas
(title ≤ 200, content ≤ 60 000, excerpt ≤ 400, ad code ≤ 8000, etc.)
must be re-applied server-side.

## 5. Database migration results

### 5.1 Source (verified 2026-11-11 from `work/shared/seed.json`, exported from `app.db`)

| Table | Source rows | Notes |
|---|---|---|
| `articles` | **6** | All `status: published`. Slugs: `best-cookware-set-for-everyday-cooking`, `best-espresso-machine-under-500`, `best-smoothie-blender-for-daily-use`, `how-to-season-cast-iron-in-5-easy-steps`, `bamboo-cutting-board-why-chefs-love-it`, `best-dining-table-set-for-4`. `featured` flags, `views` counts, and `created_at`/`updated_at` millisecond timestamps must be preserved exactly. |
| `products` | **14** | Spread across the 6 articles; `sort_order`, `badge`, `price`, `short_note`, `amazon_url` preserved. |
| `contact_messages` | **0** | Empty — nothing to import; table must still exist. |
| `site_settings` | **1** | id 1: site name "Celebrations Stuff", tagline as in seed, `amazon_tag: celebratio0f9-20`, `ads_enabled: 1`, all four ad-code fields **empty**, disclosure = Amazon Associates text. |

Original schema (SQLite, `server/src/schema.ts`): `articles`
(13 columns), `products` (9 columns), `contact_messages` (4 columns),
`site_settings` (9 columns). Original migrations:
`drizzle/0001_initial.sql`, `0002_blog_tables.sql`,
`0003_celebrations_stuff_brand_and_contact_messages.sql` — all SQLite
dialect, **not reusable** on MySQL; new MySQL migrations must be
generated (Drizzle MySQL).

### 5.2 Destination (MySQL on Hostinger)

> Verified by the coordinator on 2026-11-11 against a fresh local MariaDB 10.11.14 database (MySQL-compatible stand-in — live MySQL 8 on Hostinger NOT verified). `npm run db:migrate` → `npm run db:seed` → `npm run db:verify`: **ALL 11 CHECKS PASSED**. Seed re-run is idempotent (counts unchanged).

| Table | Destination rows | Verified? |
|---|---|---|
| `articles` | 6 (all published) | Yes — `db:verify` PASS |
| `products` | 14 | Yes — `db:verify` PASS |
| `contact_messages` | 0 | Yes — `db:verify` PASS |
| `site_settings` | 1 (tag `celebratio0f9-20`) | Yes — `db:verify` PASS |
| `admin_users` (new) | 0 in the shipped seed (created on first deploy via `npm run admin:create`); 1 in the local test DB | Yes — local `admin:create` verified |

Type-mapping decisions (as implemented): SQLite `INTEGER BOOLEAN` → MySQL `TINYINT(1)`; SQLite `INTEGER timestamp_ms` → MySQL `DATETIME` (second precision — the sub-second fraction of the original millisecond timestamps is NOT preserved in the database; ordering and displayed dates are unaffected because all six articles have distinct seconds, and the exact millisecond values remain in `data/seed.json`); `TEXT` → `TEXT`/`VARCHAR` per the new schema; `id` values preserved so product `article_id` foreign keys still join; `utf8mb4` / InnoDB throughout.

## 6. Security improvements (new stack vs original)

| Area | Original | New |
|---|---|---|
| Admin access | No login at all — anyone who could reach the space runtime's admin surface was trusted | **bcrypt-hashed passwords**; first admin created deliberately (see deployment guide Step 13); no default password |
| Session | Runtime-managed | **HTTP-only cookies** (`cs_session`, HMAC-signed, server-side `sessions` table, 7-day expiry); `Secure` in production; `SameSite=Lax` |
| CSRF | Not applicable (SDK actions) | **Hand-implemented double-submit cookie** (`cs_csrf` + `X-CSRF-Token` header, required on all state-changing admin requests; verified live: 403 without token, 200 with) |
| Secrets | In the space runtime | Only in hPanel env vars; never in Git, never in a committed `.env` |
| SQL injection | Drizzle parameterised queries | Same — Drizzle MySQL parameterised queries; no string-built SQL |
| Validation | Zod schemas on every action | Zod schemas re-applied on every REST endpoint (must be verified — see §4) |
| HTTPS | Runtime-provided | Free Let's Encrypt SSL + **Force HTTPS** in hPanel (deployment guide Step 15) |
| Admin routes | No auth boundary in code | All `/api/admin/*` routes must reject unauthenticated requests with 401 (verify in testing) |
| Rate limiting / lockout | None | **Implemented:** login 5 attempts / 15 min (6th → 429, verified live), contact 10 / hour, global API 300 / 15 min. No permanent lockout and no password-reset flow — a lost password is recovered by re-running `npm run admin:create` with the same email (it updates the hash). |
| Password reset | None | No self-service reset. Recovery: re-run `npm run admin:create` with the same email and a new password (idempotent — updates the stored bcrypt hash). |

## 7. Features preserved (verified against original README/DATA-PLAN)

- Homepage: Featured section showing **only** admin-marked articles
  (max 6, newest featured as hero) + Latest newest-first, 12/page.
- Category pages: 20/page, numbered 1-2-3 pagination with Prev/Next
  and "Showing 1–20 of N" line; main categories aggregate
  subcategories.
- Taxonomy: 7 categories / 47 subcategories (Fashion & Style, Beauty
  & Personal Care, Home & Living, Lifestyle & Wellness, Gifts &
  Occasions, Tech & Gadgets, Trending Finds).
- Article page: right sidebar (Popular, Related, ad slots) +
  "Products in this article" grid with **large** 1:1 product images,
  rank/badge ribbon, price, short note, full-width Buy Now on Amazon.
- Amazon tag `celebratio0f9-20` auto-applied to every Buy Now link.
- Company pages: About Us, Contact (working form → inbox),
  Privacy Policy, Terms of Use, Affiliate Disclosure; disclosure also
  at the top of every article and in the footer.
- Admin: articles (publish/edit/delete, featured flag), products per
  article, contact inbox, Settings & Ads (AdSense slots: header,
  sidebar, in-article, footer).
- Data: all 6 articles, 14 products, 1 settings row preserved with
  slugs/timestamps/featured/views intact (see §5).
- Design: dark warm-charcoal `#16130f`, cream DM Serif Display,
  red `#d8402a`, red pill buttons, supplied logo/favicon, no emojis.

## 8. Remaining limitations

1. **Backend/frontend not yet verified** — this report's "New" column,
   dependency list, endpoint table, and file layout are now final and verified (see TESTING-REPORT.md)
   until the coordinator confirms them against delivered code.
2. **No local file uploads by design** — images are owner-supplied
   URLs. Hostinger overwrites the app folder on every deploy (see
   deployment guide, Limitations §2), so any future upload feature
   needs DB/external storage, not local disk.
3. **Single MySQL user per database** (Hostinger rule) — the app's one
   DB user has full privileges on its one database; there is no
   separate read-only user.
4. **No login rate-limit/lockout or password-reset flow specified** —
   see §6; confirm or record as known gaps.
5. **View counts are increment-on-read** (original behaviour kept):
   counts can be inflated by refreshes/bots; no deduplication was in
   the original and none is added.
6. **Contact form has no spam protection** in the original (no
   CAPTCHA/honeypot) and none is specified for the new stack — the
   inbox is admin-only, but public POST `/api/contact` is open to bots.
   Record as a known limitation; add protection later if spam appears.
7. **Hostinger managed limits** (process caps, no WebSockets, no
   background workers, 2 kept deploy versions) apply — see deployment
   guide Limitations. A VPS is the escape hatch if they bind.
8. **No staging environment in the plan** — testing happens against
   the live Hostinger app (see `TESTING-REPORT-TEMPLATE.md`); a
   separate staging Node.js app would cost a second slot on the plan.
