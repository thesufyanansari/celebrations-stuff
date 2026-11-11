# Celebrations Stuff — Hostinger-Ready Website

Amazon affiliate blog with an admin backend. Dark warm-charcoal design,
cream serif headlines, red accent. No emojis. Migrated from the original
Bun + Hatch Space + SQLite app to a fully independent
**Node.js + Express + MySQL** app — no Bun, no Hatch SDK.

## Quickstart (local)

```bash
npm install
npm run build          # TypeScript server + Vite client
# database (MySQL 8 / MariaDB 10.11+)
npm run db:migrate     # creates tables (drizzle/0001, 0002)
npm run db:seed        # imports the 6 articles + 14 products (idempotent)
npm run db:verify      # 11 checks, all must PASS
npm run admin:create   # creates the first admin (ADMIN_EMAIL / ADMIN_PASSWORD env, min 12 chars)
npm run prerender      # static HTML snapshots for crawlers (prerender/)
npm start              # serves http://localhost:3000
```

Copy `.env.example` to `.env` and fill it in (never commit `.env`).

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Build server, then watch-run it |
| `npm run build` | `tsc` server + Vite client build |
| `npm start` | `node dist/server/src/server.js` (binds `0.0.0.0:$PORT`) |
| `npm run db:migrate` / `db:seed` / `db:verify` | Migrations / idempotent data import / verification |
| `npm run admin:create` | Create/update the admin account |
| `npm run prerender` | Regenerate crawler snapshots in `prerender/` |
| `npm run typecheck` | `tsc --noEmit` (server + client) |

## Layout

- `client/` — React 19 + Vite + Tailwind 4 frontend (`src/App.tsx`,
  `src/api.ts` typed HTTP client, `src/seo.ts`, `src/theme.css`).
  Build output `client/dist/` is regenerable (`npm run build`).
- `server/src/` — Express API (`server.ts`, `routes.ts`, `auth.ts`,
  `db.ts`, `schema.ts`, `validation.ts`, `serializers.ts`, `lib.ts`,
  `prerender.ts`). Entry: `dist/server/src/server.js`.
- `scripts/` — `db-migrate.ts`, `db-seed.ts`, `db-verify.ts`,
  `admin-create.ts`.
- `drizzle/` — MySQL migrations (`0001_initial.sql`,
  `0002_admin_users_sessions.sql`).
- `data/` — `seed.json` (source data, 6 articles / 14 products /
  0 messages / 1 settings row) and `import.sql` (same data as MySQL
  `INSERT ... ON DUPLICATE KEY UPDATE` for phpMyAdmin).
- `prerender/` — static HTML snapshots of the 6 published articles
  (title/meta/canonical/OG/JSON-LD), served to crawler user-agents.
  Rebuild after publishing: `npm run prerender`.

## Environment variables

See `.env.example`: `NODE_ENV`, `PORT`, `DATABASE_URL` (or
`DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASSWORD`/`DB_NAME` — use
`DB_HOST=127.0.0.1` on Hostinger, never `localhost`),
`SESSION_SECRET`, `SITE_URL`, `ADMIN_EMAIL`/`ADMIN_PASSWORD`
(one-time admin creation only).

## Admin

Open `https://<your-domain>/#/admin` and sign in. The admin can
publish/edit/delete articles, mark featured (several can be featured at
once), add products to an article, read/delete contact messages, and
change Settings & Ads (Amazon tag `celebratio0f9-20`, AdSense slots,
affiliate disclosure). Auth is bcrypt + HTTP-only session cookie +
double-submit CSRF (`cs_csrf` + `X-CSRF-Token`); login is rate-limited
(5 attempts / 15 min). There is no self-service password reset —
re-run `npm run admin:create` with the same email to set a new password.

## Deployment

Read **`HOSTINGER-DEPLOYMENT.md`** (all 20 steps, beginner-friendly).
Final config: **Node 22.x**, install `npm install`, build
`npm run build`, start `npm start`, entry
`dist/server/src/server.js`. **Migration report:**
`MIGRATION-REPORT.md`. **Test report:** `TESTING-REPORT.md`.

## Notes / limitations

- Images are owner-supplied URLs (Amazon product images); there is no
  local upload feature, because Hostinger overwrites the app folder on
  every deploy — local uploads would not survive.
- Article URLs are clean paths (`/article/<slug>`, `/category/<name>`,
  `/about` …); the SPA boots into the matching view, and crawlers get
  the prerendered snapshot. Sitemap: `/sitemap.xml`, robots:
  `/robots.txt`.
- Timestamps in MySQL are `DATETIME` (second precision); the exact
  millisecond values from SQLite live in `data/seed.json`.
- Live MySQL 8 on Hostinger and the Hostinger deployment itself were
  NOT verified in this sandbox (no Hostinger access) — see
  `TESTING-REPORT.md` for exactly what was and was not tested.
