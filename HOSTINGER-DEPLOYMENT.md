# Celebrations Stuff — Hostinger Deployment Guide

> **Status:** Written 2026-11-11 from Hostinger's official docs as read on 2026-11-11.
> No Hostinger account access was available in this sandbox — every hPanel
> click-path below is quoted from Hostinger's own documentation (see
> §0 Sources), not from a live run-through. Steps that could **not** be
> verified against an official doc are marked **UNVERIFIED**.
>
> **Never put real credentials in this file, in Git, or in a `.env` file
> you commit.** Secrets live only in hPanel → Environment Variables.

## 0. Sources consulted (2026-11-11)

| # | What it proves | URL | Doc date |
|---|---|---|---|
| S1 | Node.js Web App: plans, 4 deploy methods, versions 18/20/22/24, build settings, `hbuilds/` file layout, "files overwritten every deployment", env-var dashboard, Restart button, npm-via-SSH limitation | https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/ | Updated 2026-11-11 |
| S2 | MySQL → Node.js: create DB, host **127.0.0.1** (NOT `localhost`), port 3306, env-var options, restart after env change, mysql2 example, "Hostinger offers MySQL databases only" | https://www.hostinger.com/support/connecting-a-hostinger-mysql-database-to-a-node-js-application/ | Updated 2026-10-29 |
| S3 | Create a MySQL DB: one user per DB, `u123456789_` prefix cannot be removed, password ≥ 8 chars with number + upper + lower case, multiple users need VPS | https://support.hostinger.com/en/articles/1583542-how-to-create-a-new-mysql-database | Updated 2026-10-29 |
| S4 | Env vars during deploy: Hostinger detects variable names from source, Import .env, values are NOT stored in the repo, never commit secrets | https://www.hostinger.com/support/how-to-add-environment-variables-during-node-js-application-deployment/ | Updated 2026-10-29 |
| S5 | Env vars after deploy: runtime vars apply after Restart; build-time vars (`VITE_*`, `NEXT_PUBLIC_*`) need a full redeploy; Hostinger keeps **no history/backup** of env vars | https://www.hostinger.com/support/how-to-edit-or-add-environment-variables-after-deployment/ | Updated 2026-10-29 |
| S6 | Import a DB: `.sql`/`.sql.zip` via phpMyAdmin; file must not contain `CREATE/DROP DATABASE`; SUPER privileges need VPS | https://www.hostinger.com/support/1864324-how-to-upload-and-set-up-your-database-at-hostinger/ | Updated 2026-10-30 |
| S7 | SSL: free SSL, Security → SSL → Install SSL → Force HTTPS; SSL only issues after the domain resolves to Hostinger | https://www.hostinger.com/tutorials/site-cant-provide-secure-connection-error | 2026-06-23 |
| S8 | SSH (general/shared): Advanced → SSH Access, custom port **65002**, username = FTP username | https://www.hostinger.com/tutorials/ssh-connection-refused/ (Hostinger tutorial) | Updated 2026-09-29 |
| S9 | SSH (Agency plans): Advanced → Remote Access, toggle SSH/SFTP ON | https://www.hostinger.com/support/10657418-hostinger-agency-hosting-plans-how-to-use-remote-access-ssh-sftp/ | Updated 2026-10-29 |

Third-party corroboration only (NOT official Hostinger docs — treat as
unverified hints, not facts): Node.js limits per plan (Business/Unlimited:
5 Node.js websites; Cloud: 10) and process limits (Business NPROC 120) —
https://hostingrevelations.com/does-hostinger-support-node-js/ (citing a
Hostinger limits page updated 2026-10-21, which was not opened directly);
"apps stop after a stretch with no traffic" / 120-second request cutoff /
no inbound WebSockets — reported by third-party guides, **UNVERIFIED**
against official docs.

## Recommended deployment configuration

> ⚠️ **Coordinator note:** the backend and frontend subagents had not
> delivered a `package.json` when this guide was written
> (`work/backend/` and `work/frontend/` were empty on 2026-11-11). The
> values below are the **recommendation** derived from the verified
> Hostinger version range. The coordinator must confirm the real entry
> file name and script names against the final `package.json` before
> deploying, and correct this section if they differ.

| Setting | Recommended value | Why |
|---|---|---|
| Plan | **Business Web Hosting or higher** (Cloud if traffic grows) | Official doc S1: Node.js Web Apps exist **only** on Business/Unlimited and Cloud plans. Premium/Single **cannot** run a Node.js app. |
| Node.js version | **22.x** | Verified supported range is **18.x, 20.x, 22.x, 24.x** (S1); 22 is Hostinger's default and an LTS version. 20.x is the other LTS choice. Do **not** use Bun — Hostinger runs Node.js only. |
| Deployment source | GitHub repo (preferred) or ZIP upload | S1: GitHub gives automatic rebuilds on every push; ZIP has no auto-redeploy. |
| Architecture | **One** Node.js Web App: Express API serves `/api/*` **and** the built Vite frontend (static `dist/`) from the same origin | Uses 1 of the 5 Business-plan Node.js slots; same-origin cookies work with no CORS setup. A two-app split (API app + frontend app) is possible but costs 2 slots and needs CORS/cookie-domain config. |
| Package manager | npm | Hostinger detects it from the lockfile (S1). |
| Install command | `npm install` (or `npm ci` if a `package-lock.json` is shipped) | S1: install runs automatically at deploy. |
| Build command | `npm run build` | Must compile the server TypeScript **and** build the Vite client. Confirm the script does both. |
| Start command | `npm start` | Must run the compiled server entry file. |
| Entry file | `dist/server/src/server.js` (compiled from `server/src/server.ts`) | S1: for "Other"/backend apps Hostinger asks for the entry file (`index.js`, `server.js`, …). It must end in `.js`, `.mjs`, or `.cjs`. |
| Output directory | `dist` (client build output, served by Express) | S1: common values are `dist`, `build`, `out`, `.next`. Confirm against the Vite config. |
| PORT | **Do not set `PORT` yourself.** Code must listen on `process.env.PORT` (fallback `3000` locally) and bind `0.0.0.0`. | Hostinger assigns the port. Multiple third-party guides corroborate that Hostinger injects `PORT`; the official Node.js doc read here does not print the PORT value, so this is **corroborated, not directly quoted**. Hard-coding a port is the #1 cause of 502s. |
| DB host | `127.0.0.1`, port `3306` | S2, verbatim: "`localhost` instead of `127.0.0.1` causes an 'Access denied for user …@'::1'' error on Node.js 17 and newer." |

### Environment variables (set in hPanel — never in Git)

| Variable | Value / note |
|---|---|
| `NODE_ENV` | `production` |
| `DB_HOST` | `127.0.0.1` |
| `DB_PORT` | `3306` |
| `DB_USER` | Full username from hPanel, e.g. `u123456789_celebrations` (prefix included) |
| `DB_PASSWORD` | The password you chose when creating the DB |
| `DB_NAME` | Full database name from hPanel, e.g. `u123456789_celebrations` |
| `SESSION_SECRET` | A long random string, generated fresh (e.g. `openssl rand -base64 32` on your own machine). Never reuse the DB password. |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Only for the one-time first-admin seed (Step 13). Remove/rotate afterwards — see Step 13. |
| `SITE_URL` | `https://<your-domain>` — used for sitemap URLs, canonical/OG links and prerendered pages. No `CLIENT_ORIGIN` variable exists. |
| `VITE_API_URL` | Leave **blank/unset** when the API is same-origin (browser uses relative `/api` requests). If set, it is a **build-time** variable: changing it needs a full redeploy (S5). |

Keep your own secure copy of every env-var value: "The Hostinger
dashboard doesn't keep a history or backup of environment variables"
(S5).

---

## The 20 steps

### Step 1 — Open hPanel

1. Go to https://hpanel.hostinger.com and sign in with the Hostinger
   account that owns the hosting plan.
2. Confirm the plan is **Business Web Hosting (or Unlimited) or a Cloud
   plan**. If it is Premium/Single, Node.js Web Apps are not available —
   upgrade first (S1: "If you're currently on a different plan, you can
   upgrade your hosting plan through Hostinger dashboard").

### Step 2 — Create the Node.js Web App

1. In the Hostinger dashboard sidebar go to **Websites → Create site**.
2. Choose **Web App** (S1).
3. Pick the deployment method:
   - **Import Git Repository** (recommended) — connect GitHub, pick the
     repo/branch (usually `main`). Every push rebuilds and redeploys
     automatically. One hosting plan connects to **one** GitHub account
     at a time (S1).
   - **Upload your website files** — upload a `.zip` of the project.
     No automatic redeploy on code changes; you re-upload to update.
   - Template / Hostinger Connector / CLI (`hostinger up`) are also
     offered (S1) but are not the path for this migration.
4. Do **not** click Deploy yet — first finish Steps 3–10 below, or be
   ready to edit build settings and env vars immediately after, because
   the first build needs the DB variables to exist (Step 6) and the
   correct Node version (Step 8).

> Note (S1 FAQ): a Node.js website must be added as a **new** website.
> An existing WordPress/PHP website cannot be switched to Node.js in
> place. If the domain already hosts another site, back it up, remove
> that website (leaving "Delete email service" unchecked to keep email),
> then create the Web App on the same domain. A subdomain is created as
> its own website, not a subfolder.

### Step 3 — Connect the domain

1. During **Create site**, enter the domain (e.g.
   `celebrationsstuff.com`) or pick the free `*.hostingersite.com`
   subdomain Hostinger offers, to go live first and attach the real
   domain later.
2. If the domain is registered elsewhere, point it at Hostinger: either
   change its nameservers to Hostinger's, or add the A record Hostinger
   shows for the site. DNS can take minutes to 24–48 hours to propagate.
3. **UNVERIFIED detail:** the exact "connect a custom domain to a
   Node.js application" click-path was referenced but not read in full
   (S1 links to it as a separate doc). Use the flow hPanel shows during
   Create site; if it diverges, follow the linked Hostinger doc, not
   this guide.

### Step 4 — Create the MySQL database

1. Go to **Websites → Manage site**, then **Databases → Management**
   (S2/S3).
2. Make sure the correct website/domain is selected in the dropdown.
3. Under **Create a New MySQL Database And Database User**, enter:
   - **Database name** — e.g. `celebrations` (Hostinger prefixes it:
     `u123456789_celebrations`).
   - **Username** — e.g. `celebrations` (also prefixed).
   - **Password** — strong, and per S3 it must contain **at least one
     number, one upper-case and one lower-case letter, minimum 8
     characters**. Save it in a password manager immediately — Hostinger
     does not let you view it again later.
4. Click **Create**. The DB appears in **List of Current MySQL
   Databases And Users**.
5. Rules from S3: the `u123456789_` prefix **cannot be removed or
   changed**; **each database supports only one database user** (more
   users require a VPS plan).

### Step 5 — Obtain the DB host / user / password / name

From the same **Databases → Management** list, copy exactly:

| Item | Value |
|---|---|
| Host | `127.0.0.1` (S2 — for a Node.js app on the same account; do **not** use `localhost` and do **not** use the remote hostname such as `srv123.hstgr.io`, which is only for connections from outside Hostinger) |
| Port | `3306` |
| Database name | Full name **with** prefix, e.g. `u123456789_celebrations` |
| Username | Full username **with** prefix, e.g. `u123456789_celebrations` |
| Password | The one you set in Step 4 |

These go into the env vars in Step 6 — never into the code or Git.

### Step 6 — Configure environment variables

1. In the Node.js website dashboard, open **Environment Variables**
   (S1 dashboard quick links; S4).
2. At the **Review build settings** step Hostinger detects variable
   names from your source code and shows **Action required** for keys
   with no value yet. Enter a value for each, or click **Add more** /
   **Import .env** to add missing ones (S4). (Importing a `.env` file
   imports the *values you paste* — do not upload a real `.env` file
   containing production secrets into the repo; type or paste them in
   hPanel only.)
3. Enter every variable from the table in "Recommended deployment
   configuration" above.
4. Click **Finish** / **Apply changes**.
5. Know the two kinds (S5): **runtime** variables (DB credentials,
   secrets) apply after a **Restart**; **build-time** variables
   (`VITE_*`, `NEXT_PUBLIC_*`) are baked in at build time and need a
   full **redeploy**.

### Step 7 — Upload the ZIP or connect Git

- **Git (recommended):** during Create site choose **Import Git
  Repository**, authorize Hostinger's GitHub App, select the repo and
  branch. A public repo can be deployed by pasting its URL with no
  authorization (S1). Pushes to the chosen branch trigger a rebuild
  automatically. Hostinger also builds a temporary preview for each
  pull request (S1).
- **ZIP:** choose **Upload your website files** and upload the `.zip`.
  The ZIP must contain the project at its root (with `package.json` at
  the top level, not nested one folder deep) and must **exclude**
  `node_modules/`, `.git/`, `.env`, and the old `app.db` SQLite file.
  Your uploaded ZIP is saved automatically (S1). Re-upload for every
  update.
- **Do not include in the ZIP/repo:** `node_modules`, `.env`,
  `app.db` / `app.db-wal` / `app.db-shm`, OS junk (`.DS_Store`).

### Step 8 — Configure the Node version

1. In the build-settings screen, set **Node.js version = 22.x**.
2. Verified range (S1): **18.x, 20.x, 22.x, 24.x**; 22 is the default.
   20.x and 22.x are the LTS versions.
3. If the project ships an `.nvmrc` or an `engines` field in
   `package.json`, make it say the same version — third-party reports
   say a mismatch can fail builds without a clear error (**UNVERIFIED**
   against official docs; cheap insurance anyway).

### Step 9 — Configure install / build commands

Hostinger auto-detects the framework and suggests build settings; check
every field before deploying (S1):

| Field | Value |
|---|---|
| Framework | `Express.js` if detected; otherwise **Other** (the project is Express + Vite/React, which Hostinger lists under frontend frameworks, so either detection is acceptable — what matters is the commands below) |
| Package manager | npm |
| Install command | `npm install` (or `npm ci`) |
| Build command | `npm run build` — must build server TS **and** the Vite client |
| Output directory | `dist` (confirm against Vite config) |
| Entry file | `dist/server/src/server.js` |

If the framework type is "Other", Hostinger asks for **Output
directory** and **Entry file** manually (S1). If you are unsure, check
`package.json` / the build config — do not guess.

### Step 10 — Configure the start command

1. Set **Start command = `npm start`**.
2. `npm start` runs `node dist/server/src/server.js` — the server listens on `process.env.PORT` (fallback 3000) and binds `0.0.0.0`.
3. **Do not** put migration/seed commands in the start command: a
   start command that runs migrations on every boot can re-run the
   import or fail the boot. Migrations/import are Steps 11–12, done
   once, deliberately.

### Step 11 — Run the MySQL migrations

Do this **before** the first real deploy finishes, or immediately after
with the app restarted — the tables must exist before the API can serve
anything. Pick **one** method:

**Method A — phpMyAdmin import (recommended, no SSH needed).**
1. **Databases → Management → Enter phpMyAdmin** next to the new DB.
2. Open the **Import** tab, choose the migration `.sql` file supplied
   with the migrated project (the MySQL schema — import **both** files in order: `drizzle/0001_initial.sql` (articles, products, contact_messages, site_settings) then `drizzle/0002_admin_users_sessions.sql` (new `admin_users` + `sessions` tables) — click **Go** after each.
3. Constraints from S6: the file must be `.sql`/`.sql.zip`, and must
   **not** contain `CREATE DATABASE` / `DROP DATABASE` commands (the DB
   already exists — create tables inside it). phpMyAdmin import limit
   is 256 MB per Hostinger's import doc (cited in S6's related list);
   our file is kilobytes.
4. Verify: phpMyAdmin shows the 5 tables; `SELECT COUNT(*)` on each is
   0 rows at this point (data comes in Step 12).

**Method B — SSH.** Only if SSH is enabled (see "No-SSH alternatives"
below). **Note the official limitation (S1 FAQ): "npm commands are run
automatically when you deploy Node.js apps, but the command cannot be
run through SSH."** So even over SSH you cannot rely on `npm run
db:migrate` inside the Node.js app folder. Prefer Method A.

**Method C — App-run migration.** NOT implemented: this app does NOT auto-migrate on boot (by design — a start command that runs migrations on every boot can fail the boot). Use Method A, or run `npm run db:migrate` from your own computer against the Hostinger database.

### Step 12 — Import the existing SQLite data

Source of truth: `data/seed.json` + `data/import.sql` in the shipped ZIP (exported from the original `app.db`). Expected source counts — **verified from seed.json on 2026-11-11**, and the destination counts below were verified by the coordinator on a fresh local MariaDB 10.11.14 database (MySQL-compatible stand-in — live MySQL 8 on Hostinger NOT verified):

| Table | Source rows |
|---|---|
| articles | 6 (all `published`) |
| products | 14 |
| contact_messages | 0 |
| site_settings | 1 (id 1, tag `celebratio0f9-20`) |

1. Use the import `.sql` (or import script) supplied with the migrated
   project, generated from `seed.json`. It must preserve **ids, slugs,
   `created_at`/`updated_at` timestamps (millisecond values), `featured`
   flags, and `views` counts** exactly — do not let MySQL re-stamp them
   with `DEFAULT CURRENT_TIMESTAMP` on import.
2. Import it via **phpMyAdmin → Import** (same as Step 11) or via the
   project's import script if one is supplied.
3. Verify with these queries in phpMyAdmin → SQL:
   ```sql
   SELECT COUNT(*) FROM articles;          -- expect 6
   SELECT COUNT(*) FROM products;          -- expect 14
   SELECT COUNT(*) FROM contact_messages;  -- expect 0
   SELECT COUNT(*) FROM site_settings;     -- expect 1
   SELECT slug, featured, views FROM articles ORDER BY id;
   SELECT amazon_tag FROM site_settings WHERE id = 1;  -- expect celebratio0f9-20
   ```
4. Destination counts verified locally by the coordinator (`npm run db:verify`: ALL 11 CHECKS PASSED): articles 6, products 14, contact_messages 0, site_settings 1 (tag `celebratio0f9-20`), featured 1 (`best-espresso-machine-under-500`), 0 orphan products, total views 25. Record the same numbers after your Hostinger import and compare.
5. Type-mapping notes for whoever generated the import: SQLite
   `INTEGER BOOLEAN` → MySQL `TINYINT(1)`; SQLite `INTEGER
   timestamp_ms` → MySQL `DATETIME` (second precision — the sub-second fraction is not preserved in the DB; ordering/displayed dates are unaffected, exact ms values remain in `data/seed.json`);
   SQLite `TEXT` → MySQL `TEXT`/`VARCHAR` as per the new schema.
   Slugs are unique — if the import fails on a duplicate key, the data
   was already imported; check counts before re-running.

### Step 13 — Create the first admin account

The original site had **no login at all** (the space runtime handled
admin access). The new stack adds bcrypt auth, so a first admin must be
created deliberately. Pick **one** method; method A needs no SSH.

**Method A — phpMyAdmin INSERT with a pre-computed bcrypt hash
(recommended, no SSH).**
1. On your own computer, generate a bcrypt hash of a strong password
   (e.g. with a small Node script using the project's `bcrypt`
   dependency — never paste the password into a website).
2. In phpMyAdmin, insert one row into the `admin_users` table (columns: `email`, `password_hash`, `created_at`):
   ```sql
   INSERT INTO admin_users (email, password_hash, created_at)
   VALUES ('<your-email>', '<bcrypt-hash>', NOW());
   ```
3. Log in once, then **change the password from the admin panel** if it
   offers that, and delete any seed credentials from env vars.

**Method B — `npm run admin:create` (needs a shell with the project).** The script reads `ADMIN_EMAIL` / `ADMIN_PASSWORD` from env (min 12 chars, bcrypt cost 12, idempotent — re-running with the same email updates the password). It does NOT run on boot, and Hostinger's Node.js FAQ says npm commands cannot be run through SSH for Node.js apps — so on Hostinger prefer Method A. If you run the project locally/CI against the Hostinger DB, Method B is the easiest path; never leave the password in env vars afterwards.

**Method C — SSH seed script.** Only if SSH works for this app (see
Limitations — the official Node.js doc says npm cannot be run through
SSH for Node.js apps, so this may not work; try A or B first).

Whichever method: use a **unique, strong password**, store it in a
password manager, and never share it in chat, email, or a file.

### Step 14 — Deploy

1. Click **Deploy** (or push to the connected GitHub branch for an
   automatic deploy).
2. Watch the **Deployments** page in the website dashboard — it shows
   each build's timestamp and status (S1). A deployment that fails
   leaves the previous live version in place (S1).
3. If the build fails, open the deployment log from the dashboard and
   match the error against Step 20 before changing anything.
4. After a successful deploy you will see a preview screenshot of the
   built site (S1) — a quick visual confirmation, not a substitute for
   Step 17's checks.

### Step 15 — Enable HTTPS

1. Go to **Websites → Manage site → Security → SSL** (S7).
2. If the status is not **Active**, click **Install SSL** and select the
   domain. Hostinger's free SSL (Let's Encrypt) usually installs
   automatically when the site is added, and renews automatically.
3. Turn on **Force HTTPS** on the same page (S7: "Hostinger forces
   HTTPS by default once the certificate is active" — verify it anyway;
   if the site still opens over `http://`, use the three-dot menu →
   **Force HTTPS**).
4. SSL is only issued **after the domain resolves to Hostinger** (S7) —
   if Install fails, wait for DNS propagation (Step 3) and retry.
   Subdomains need their own SSL: create the subdomain first, then
   install SSL on it.

### Step 16 — Verify domain routing

1. Open `https://<your-domain>` in a browser (private window, to dodge
   cache). You should see the Celebrations Stuff homepage, with the
   padlock icon.
2. Check `http://<your-domain>` redirects to `https://` (Force HTTPS
   from Step 15).
3. Check `https://www.<your-domain>` too, if you use `www` — it must
   resolve to the same site, not a Hostinger parking page.
4. If the domain shows a parking/default page, DNS is still propagating
   or the domain is attached to the wrong website in hPanel — re-check
   Step 3, then wait (up to 24–48 h worst case) before assuming a code
   problem.

### Step 17 — Test frontend + backend

Run through this list (the full scripted version is in
`TESTING-REPORT-TEMPLATE.md`):

1. Homepage loads: Featured section (only admin-marked articles) +
   Latest newest-first.
2. Open an article by slug, e.g.
   `https://<your-domain>/article/best-cookware-set-for-everyday-cooking`
   — article body, right sidebar, "Products in this article" grid,
   Buy Now links containing `tag=celebratio0f9-20`.
3. Category page: 20 per page, numbered pager (1 2 3 …).
4. About / Contact / Privacy / Terms / Affiliate Disclosure pages load.
5. Submit the Contact form (test message) → it must appear in Admin →
   Inbox; then delete the test message.
6. Check the API directly: `https://<your-domain>/api/settings` (or
   the health endpoint `GET /api/health` (returns `{"ok":true,"status":"ok"}`)
   returns JSON, not an HTML error page. An HTML response on an `/api`
   route means the frontend fallback is swallowing API routes — a
   backend routing bug, not a Hostinger problem.
7. View an article twice and confirm the view count increments by 1
   each time (original behaviour: `getArticle` increments views).
8. Confirm the AdSense slots render only the codes from Settings (they
   are empty in the imported data — no ads will show until codes are
   added in Admin → Settings).

### Step 18 — Access the admin panel

1. Go to `https://<your-domain>/#/admin` (the admin view; the clean path `https://<your-domain>/admin` also boots into it).
2. Log in with the admin account from Step 13.
3. Confirm: Articles list shows all 6 imported articles; Products show
   per article; Inbox is empty (0 messages imported); Settings shows
   site name "Celebrations Stuff", tag `celebratio0f9-20`, ads enabled,
   disclosure text.
4. If login fails with a cookie error, check: site is on HTTPS (Step
   15), cookies are not blocked, and the backend sets its auth cookie
   for the same domain (not a different subdomain).

### Step 19 — Publish the first article

1. In Admin, create a **draft** article first (title, category from the
   7-category taxonomy, cover image URL, a short body, one product).
2. Save as draft → confirm it does **not** appear on the public
   homepage or category pages.
3. Mark it **featured** and publish → confirm it appears in Featured
   (max 6) and at the top of Latest.
4. Open its public page, click a Buy Now link, confirm the Amazon URL
   carries `tag=celebratio0f9-20`.
5. Delete the test article (and its product) if it was only a test, so
   the live site starts clean — or keep it if it is real content.

### Step 20 — Troubleshoot deployment failures

| Symptom | Most likely cause | Fix |
|---|---|---|
| Build fails: "Failed to build the application" | Wrong Node version; missing build script; `npm install` error (e.g. a `file:` dependency still in `package.json` — the old `@hatch/space-sdk` must be gone) | Set Node 22.x (Step 8); check the deployment log's exact error; confirm `package.json` has no `file:/opt/hatch/...` dependency and no `bun` scripts |
| 502 / "Application failed to start" | App not listening on `process.env.PORT`; hard-coded port; entry file wrong; crash on boot (e.g. DB credentials wrong) | Code must read `process.env.PORT` and bind `0.0.0.0`; check entry file (Step 10); check env vars (Step 6); read the app log in the dashboard |
| 403 after redeploy | `.htaccess` routing to the `nodejs` directory is wrong | S1: "Redeploying the application regenerates this file." Redeploy; do not hand-edit `.htaccess` under `public_html` (it is overwritten) |
| `Access denied for user …@'::1'` | `DB_HOST=localhost` | Set `DB_HOST=127.0.0.1` and **Restart** the app (S2) |
| `Cannot connect to MySQL server` | Wrong host/port/credentials | Host `127.0.0.1`, port `3306`, full prefixed user/db names (S2/S3); restart after any env change |
| Env-var change has no effect | Runtime var needs Restart; build-time var (`VITE_*`) needs redeploy | S5: Restart from the dashboard for runtime vars; redeploy for build-time vars |
| Changes not showing after deploy | Browser/CDN cache, or old build still live | Hard-refresh; check the Deployments page timestamp (S1); redeploy |
| Deployment stuck on "Deploying" | Previous deployment hung | Third-party report: it fails automatically after 30 minutes (**UNVERIFIED** officially). Wait, then redeploy. If it repeats, contact Hostinger support with the deployment ID/time |
| Site shows old/previous version after failed deploy | By design | S1: "If a deployment fails, your existing live version stays in place." Fix the error and deploy again |
| Manual file edits disappear | By design | S1: "Files under `hbuilds/` and `public_html` are managed by the deployment system and are overwritten on every deployment. Manual edits … won't persist." Always change source/Git and redeploy |

If none of the above fits: copy the **exact** error text from the
deployment/application log and contact Hostinger support from hPanel
("Ask" button) — do not paste secrets into the support chat.

---

## Dev vs prod differences

| Area | Local dev | Hostinger production |
|---|---|---|
| Runtime | `node`/`npm run dev` on your machine; Bun is **not** used any more | Node.js 22.x managed by Hostinger; no Bun, no `bun install` |
| Database | Local MySQL (or a local `.env` pointing at a dev DB) | Hostinger MySQL, host `127.0.0.1`, prefixed names; credentials only in hPanel env vars |
| Env vars | `.env` file (never committed) | hPanel → Environment Variables; no `.env` file on the server; Hostinger keeps no backup of them (S5) — keep your own copy |
| PORT | `3000` fallback (or whatever you run locally) | Assigned by Hostinger; code reads `process.env.PORT` |
| Cookies/auth | `http://localhost` — `Secure` cookies will **not** work over plain HTTP | HTTPS only; `Secure`, `HttpOnly`, `SameSite` cookies as the backend sets them |
| Frontend | Vite dev server with hot reload | Static `dist/` built at deploy and served by Express (same origin) |
| File uploads | Local disk works in dev | **Do not rely on local disk** — see Limitations |
| `localhost` as DB host | Works locally | **Breaks on Hostinger** (resolves to `::1`, access denied — S2) |
| Logs | Terminal | hPanel dashboard → Deployments / app logs |
| Restarts | You restart the process | Dashboard **Restart** button (server-side apps only, S1) or redeploy |

## No-SSH alternatives

SSH is **not required** for this deployment. Every step above has a
no-SSH path:

| Task | No-SSH way (use this) | SSH way (if available) |
|---|---|---|
| Deploy code | GitHub auto-deploy or ZIP upload (S1) | Not needed |
| Run migrations / import data | phpMyAdmin → Import `.sql` (Steps 11–12) | — |
| Create first admin | phpMyAdmin INSERT with pre-computed bcrypt hash (Step 13, Method A) | Seed script (may not work — see below) |
| Set config | hPanel → Environment Variables | — |
| Restart app | Dashboard **Restart** button (S1) | `touch tmp/restart.txt` in `domains/<domain>/public_html` (S2) — only if SSH works |
| View logs | Dashboard → Deployments / app logs | — |
| Inspect files | hPanel → File Manager (`hbuilds/current/nodejs`, `public_html`) | — |

**SSH status — read carefully.** SSH access in general exists on
Hostinger shared plans (Advanced → SSH Access, port 65002, S8; Agency
plans: Advanced → Remote Access, S9). **But** the official Node.js doc
states: "On Business and Cloud plans, npm commands are run
automatically when you deploy Node.js apps, **but the command cannot
be run through SSH**" (S1 FAQ 4). So even with SSH enabled, do **not**
plan on running `npm`, `npx drizzle-kit`, or a seed script over SSH
inside the Node.js app — it is documented as unavailable for Node.js
apps. Whether an interactive SSH shell works at all for a Node.js Web
App account, and which directories it can reach, is **UNVERIFIED** —
treat SSH as a bonus, never as a required step. If SSH turns out to be
unavailable, nothing in this guide breaks.

## Limitations — what requires a VPS or a different method

1. **Plan floor.** Node.js Web Apps need Business/Unlimited or Cloud.
   Premium/Single cannot run them at any price (S1). There is no
   workaround on those plans except serving a *static* Vite build
   (no API, no admin, no DB) — which would gut this site.
2. **Filesystem is not persistent for app files.** S1, verbatim:
   "Files under `hbuilds/` and `public_html` are managed by the
   deployment system and are **overwritten on every deployment**.
   Manual edits made through File Manager, FTP, or SSH **won't
   persist**." Each successful deployment creates a new folder under
   `hbuilds/versions/{build-id}/`, `current` is re-pointed at it, and
   only the **latest two** successful versions are kept. **Consequence:
   anything the app writes to its own folder at runtime (uploaded
   images, local files) will be wiped on the next deploy.** This site
   is safe by design — article covers and product images are
   **owner-supplied URLs** (typically Amazon image URLs), not uploads
   — so there is nothing to lose. If file uploads are ever added, they
   must go to the MySQL database (e.g. as a BLOB/URL row) or an
   external object store, **not** the app disk. Whether any directory
   *outside* `hbuilds/` survives redeploys is **UNVERIFIED** — do not
   assume one does.
3. **MySQL only, one user per database.** S2: "Hostinger currently
   offers **MySQL databases only**. Other database engines
   (PostgreSQL, MongoDB, etc.) are not supported on shared or managed
   hosting plans." S3: each database has exactly one user; multiple
   users, SUPER privileges, and other engines need a **VPS** (S3/S6).
4. **No `npm` over SSH for Node.js apps** (S1 FAQ 4, quoted above).
   All installs/builds happen through the deploy pipeline.
5. **No Stop/Delete button for a Node.js app** (S1 FAQ 2). To remove
   it you must remove the entire website (back up first — removal
   cannot be undone). To take it offline temporarily, deploy a
   maintenance page instead.
6. **Existing site cannot be converted in place** (S1 FAQ 1). A domain
   already hosting WordPress/PHP must have that website removed first
   (after backup) before a Node.js app can use the domain.
7. **One GitHub account per hosting plan** (S1). All Node.js websites
   on the plan share the same GitHub connection.
8. **Limits reported but not officially verified here:** 5 Node.js
   websites on Business/Unlimited, 10 on Cloud; process/entry-process
   caps; a 120-second request cutoff; no inbound WebSockets; apps
   idling to a stop after no traffic. All **UNVERIFIED** against the
   official docs read for this guide. If the site grows (background
   jobs, WebSockets, long requests, multiple DB users), the honest next
   step is a **VPS**, where you install and configure everything
   yourself (S1).
9. **Env vars have no history/backup in hPanel** (S5). Losing them
   means re-entering every secret by hand. Keep an offline copy in a
   password manager.
10. **Database Connect Wizard does not cover MySQL.** The wizard in
    the Node.js dashboard supports Supabase and MongoDB Atlas only
    (S1); Hostinger MySQL is connected manually with env vars (S2).
    That is the path this guide uses.
