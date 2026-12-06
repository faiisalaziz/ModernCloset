# Deploying Modern Closet

A step-by-step guide for a first-time deployer. Do the steps in order. Every step that touches a live
service says so; nothing here happens automatically. Prices and limits were checked on the providers'
own pages on **4 December 2026**: check again before you pay, they change.

Related: [RUNBOOK.md](RUNBOOK.md) (when something goes wrong) and [GO-LIVE-CHECKLIST.md](GO-LIVE-CHECKLIST.md)
(the boxes to tick on launch day).

---

## 1. What runs where (and what it costs)

| Piece | Service | Region | Why |
| --- | --- | --- | --- |
| Website and API | **Vercel Pro** | Functions in **Singapore (`sin1`)**, set in `vercel.json` | Next.js's home; preview deploys; instant rollback; cron jobs every minute |
| Database | **Neon** (PostgreSQL), **Launch** plan | **Singapore (`aws-ap-southeast-1`)** | Neon has no Mumbai region; Singapore is the closest (about 60–70 ms from Indian cities) |
| Images | Cloudinary (already set up) | global CDN | |
| Email | Resend (already set up) | | |
| Errors | Sentry, **Developer (free)** plan | | alerts with the error and where it happened |
| Uptime | Sentry Uptime (1 free monitor) or UptimeRobot (free) | | tells you when the site is down |

**Why the functions are in Singapore, not Mumbai.** A page asks the database several questions. If the
functions sat in Mumbai and the database in Singapore, every question would cross that distance. With both
in Singapore, only the shopper's one request does. Pictures, scripts and styles come from Vercel's CDN,
which has servers in India either way.

**Monthly cost, small shop (estimate):**

- Vercel Pro: **$20/month** per team, which includes $20 of usage credit. The included allowance covers a
  small shop: 1 TB data transfer and 10 million CDN requests a month. Above that you pay per use. You can
  set a spending limit with a hard stop (Settings → Billing). The **free Hobby plan won't work**: it runs
  scheduled jobs only once a day, and the email job must run every minute.
- Neon Launch: pay as you go. Compute is about $0.106 per hour of active use, storage $0.35/GB-month,
  daily snapshots $0.09/GB-month. Neon's own estimate for a small database is about **$15/month**. It
  keeps **7 days of history**, so you can restore to any moment in the last week.
- Sentry Developer: **free**: 5,000 errors/month, 1 user, 30 days of history. Team plan $26–29/month if
  you outgrow it.
- Cloudinary and Resend: their free tiers are fine to start.

**Limits to know:**

- Vercel Pro keeps **runtime logs for 1 day** only. Sentry keeps errors for 30 days. If you need longer
  logs, Vercel's Observability Plus add-on keeps them for 30 days.
- Neon's free plan keeps only 6 hours of history and has no scheduled snapshots, so use Launch for
  production. The free plan is fine for staging.

*Alternative:* Supabase has a Mumbai region. Moving would mean changing connection strings and testing
again; stay on Neon unless latency becomes a measured problem.

---

## 2. The three environments

| | Local | Staging | Production |
| --- | --- | --- | --- |
| Address | http://localhost:3000 | https://staging.<your-domain> | https://<your-domain> |
| `APP_ENV` | (unset) | `staging` | `production` |
| Database | local Postgres (`npm run db:local`) | its own Neon project (free plan is fine) | Neon project on Launch |
| Razorpay | **test** keys | **test** keys, its own test webhook | **live** keys + `PAYMENTS_MODE=live`, live webhook |
| Cloudinary folder | `modern-closet-dev` | `modern-closet-staging` | `modern-closet` (default) |
| Webhook URL | (none; use the Razorpay test dashboard's "resend") | https://staging.<domain>/api/webhooks/razorpay | https://<domain>/api/webhooks/razorpay |
| Search engines | blocked | blocked (`noindex` + robots) | allowed (`ALLOW_INDEXING=true`) |
| Password | none | **`STAGING_PASSWORD`** on every page | none |
| Email | printed in the terminal | Resend | Resend |

The app enforces these rules. A deployed server **refuses to start** if a required variable is missing,
live keys are used outside production, staging has no password, or staging shares production's
Cloudinary folder. The error message lists every problem by name.

Use **two separate Vercel projects** (`modern-closet-staging` and `modern-closet`), connected to the same
GitHub repository:
- staging deploys the `staging` branch
- production deploys `main`

Each project has its own variables, so a staging key can never leak into production.

Vercel also builds a "preview" for every other branch or pull request. Previews get no variables here, so
they won't work: test on staging instead. To stop building them: Settings → Git → **Ignored Build Step**
→ "Only build production".

---

## 3. Accounts to create (you)

1. **Vercel**: sign up with GitHub, create a team, upgrade it to **Pro**. Billing → set a monthly spending limit.
2. **Neon**: create **two projects**, both in **AWS Singapore**: `modern-closet-staging` (Free) and
   `modern-closet` (Launch).
   - A project's region can't be changed later.
   - Set the database name to `modern_closet` or keep `neondb`.
3. **Sentry**: create an organisation and a **Next.js** project. Copy its **DSN** (Settings → Client Keys).
4. **Razorpay**: you already have test keys. Live keys come after KYC (see GO-LIVE-CHECKLIST.md).
5. **Domain**: buy it from any registrar (GoDaddy, Namecheap, Hostinger, etc.) if you haven't already.

---

## 4. Environment variables (every one, and where to get it)

Set these in each Vercel project: **Settings → Environment Variables**, scope **Production**. Staging gets
its own values in its own project. Never put real values in git, chat or screenshots.
`.env.example` has the same list with notes.

| Variable | Staging | Production | Where to get it |
| --- | --- | --- | --- |
| `APP_ENV` | `staging` | `production` | type it |
| `APP_URL` | `https://staging.<domain>` | `https://<domain>` | your domain, no trailing slash |
| `DATABASE_URL` | staging Neon, **pooled** | production Neon, **pooled** | Neon → Connect → "Pooled connection" (host has `-pooler`) |
| `DIRECT_URL` | staging Neon, direct | production Neon, direct | Neon → Connect, pooling off. Only used for migrations from your computer (step 5) |
| `AUTH_SECRET` | random, 32+ chars | **different** random, 32+ chars | run `npx auth secret` on your computer |
| `CRON_SECRET` | random | **different** random | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `STAGING_PASSWORD` | 12+ chars, share with your team | **don't set** | make one up |
| `ALLOW_INDEXING` | don't set | `true` | |
| `RAZORPAY_KEY_ID` | `rzp_test_…` | `rzp_live_…` (on launch day) | Razorpay → Account & Settings → API Keys (Test or Live mode) |
| `RAZORPAY_KEY_SECRET` | test secret | live secret | shown once when you generate the key |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | same as `RAZORPAY_KEY_ID` | same as `RAZORPAY_KEY_ID` | |
| `RAZORPAY_WEBHOOK_SECRET` | the staging test webhook's secret | the live webhook's secret | the secret you type when creating the webhook (step 9) |
| `PAYMENTS_MODE` | don't set | `live` (on launch day) | |
| `CLOUDINARY_CLOUD_NAME` / `_API_KEY` / `_API_SECRET` | same account is fine | same account | Cloudinary → Settings → API Keys |
| `CLOUDINARY_FOLDER` | `modern-closet-staging` | don't set | |
| `EMAIL_PROVIDER` | `resend` | `resend` | |
| `RESEND_API_KEY` | a sending-only key | a **separate** sending-only key | Resend → API Keys |
| `EMAIL_FROM` | `Modern Closet Staging <staging@mail.<domain>>` | `Modern Closet <orders@mail.<domain>>` | a domain verified in Resend (step 8) |
| `EMAIL_REPLY_TO` | optional | your support address | |
| `SENTRY_DSN` | the Sentry DSN | the Sentry DSN | Sentry → project → Client Keys |
| `AUTH_GOOGLE_ID` / `_SECRET` | optional | optional | Google Cloud Console, one OAuth client per environment, redirect URI `<APP_URL>/api/auth/callback/google` |

**Never set on Vercel:** `TEST_DATABASE_URL`, `LOCAL_DB_PASSWORD`, `ADMIN_*`.
**Only one variable starts with `NEXT_PUBLIC_`** (the Razorpay key id). Anything with that prefix is
visible to every visitor.

The startup check is in `src/lib/env.ts`. If a deploy fails to start, open Vercel → the deployment →
**Logs**. The first line says exactly which variable to fix.

---

## 5. First deploy of staging (you, with my help if you like)

1. **Create a `staging` branch** in GitHub from `main`.
2. **Create the Vercel project:** Vercel → Add New → Project → import the GitHub repository → name it
   `modern-closet-staging`.
   - Framework: Next.js (detected). Build command and output: leave the defaults.
   - Settings → Git → **Production Branch: `staging`**.
3. **Add the staging variables** from step 4 (scope: Production).
4. **Create the staging database tables** from your computer:
   1. Create a file `.env.staging.remote` in the project folder (git ignores it) with:
      ```
      APP_ENV="staging"
      DATABASE_URL="<staging pooled URL>"
      DIRECT_URL="<staging direct URL>"
      ```
   2. Run:
      ```
      npm run env -- staging npx prisma migrate deploy
      npm run env -- staging npm run db:seed
      ```
   The helper shows which database it will touch before running.
5. **Deploy:** Vercel → Deployments → Redeploy (or push to the `staging` branch).
6. **Open `https://<project>.vercel.app`.** The browser asks for a user name (anything) and the
   `STAGING_PASSWORD`.
7. **Create your admin on staging:**
   ```
   npm run env -- staging npm run create-admin
   ```
8. **Check** that `/api/health` shows `{"ok":true}` (it skips the password).

### Seeding rules
- `npm run db:seed` only adds **settings, the starter categories and colours**. It never overwrites
  anything you changed, and a test makes sure it **never creates products, users or orders**.
- `npm run demo:data` (fake products and orders) **refuses to run against anything but a local database**.
  Never try to work around that on staging or production. Add real products in Admin › Products.

---

## 6. Production project

Same as step 5 with the production values:

1. Create the Vercel project `modern-closet` with **Production Branch: `main`**.
2. Add the production variables, at first still with **test** Razorpay keys and **without**
   `PAYMENTS_MODE`. You switch to live keys on launch day (GO-LIVE-CHECKLIST.md).
3. Create the tables:
   1. Create `.env.production.remote` with `APP_ENV="production"` and the production URLs.
   2. Run:
      ```
      npm run env -- production npx prisma migrate deploy
      ```
      The helper asks you to type `production`.
   3. Run:
      ```
      npm run env -- production npm run db:seed
      ```
4. Create the first admin:
   ```
   npm run env -- production npm run create-admin
   ```
   Then **delete `.env.production.remote`** when you're done (or keep it only on your own computer).
5. Deploy, then fill in **Admin › Settings** (business name, address, GSTIN, state, contact and grievance
   officer). Checkout refuses to work until the business state is set.

### How every later release works (migrations)

1. Merge to `staging`. Vercel deploys staging.
2. If the release has a new folder in `prisma/migrations`:
   ```
   npm run env -- staging npx prisma migrate deploy
   ```
3. Test on staging.
4. Merge `staging` into `main`. **Before** the production deploy finishes (or right after, for additive
   changes):
   ```
   npm run env -- production npx prisma migrate deploy
   ```

Our migrations only **add** things (new tables, columns, indexes) in the same release that starts using
them. Removing or renaming a column takes two releases: first stop using it, later remove it. That way the
previous version of the site keeps working with the new database, which is what makes rollback safe
(step 12).

---

## 7. Custom domain and HTTPS

In the production Vercel project: **Settings → Domains → Add** `<domain>` and `www.<domain>`.

1. Vercel shows the DNS records to add at your registrar. Usually that's an **A record** for `@`
   (Vercel's IP) and a **CNAME** for `www` (`cname.vercel-dns.com`). Use exactly what Vercel shows.
2. Choose `<domain>` as the main address and set **`www` → redirect to `<domain>`** (Vercel offers this
   in the domain settings, permanent 308).
3. HTTPS certificates are issued automatically within minutes; nothing to buy. The app adds HSTS on its
   own (browsers then always use HTTPS).
4. Staging: add `staging.<domain>` to the **staging** project (a CNAME record).
5. Update `APP_URL` in each project to the real address, then **Redeploy**.

## 8. Email DNS (so order emails don't land in spam)

In Resend: **Domains → Add domain** `mail.<domain>`. Use a subdomain, so marketing tools on the main
domain can't harm order emails. Resend shows the records to add at your registrar:

- **SPF**: a TXT record (`v=spf1 include:… ~all`) on the sending subdomain, exactly as Resend shows.
- **DKIM**: one or more TXT/CNAME records (`resend._domainkey…`).
- **MX** for bounces on the subdomain, if Resend lists one.
- **DMARC**: a TXT record on `_dmarc.<domain>`. Start with
  `v=DMARC1; p=none; rua=mailto:dmarc@<domain>` and watch the reports for two weeks. Then move to
  `p=quarantine`, and later `p=reject`, once all your legitimate mail passes.

Wait until Resend shows **Verified**, then send yourself a test order email from staging and check it
isn't in spam.

## 9. Razorpay webhooks (one per environment)

Razorpay → **Account & Settings → Webhooks → Add New Webhook**:

| | Staging (Test Mode) | Production (Live Mode, on launch day) |
| --- | --- | --- |
| URL | `https://staging.<domain>/api/webhooks/razorpay` | `https://<domain>/api/webhooks/razorpay` |
| Secret | a new long random string → staging `RAZORPAY_WEBHOOK_SECRET` | a **different** one → production `RAZORPAY_WEBHOOK_SECRET` |
| Events | `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed` | the same |
| Alert email | your email | your email |

The webhook path skips the staging password; it's protected by the signature instead. After saving,
redeploy so the new secret is picked up.

## 10. Scheduled jobs (cron)

`vercel.json` already defines them:
- send-emails: every minute
- expire-orders: every 5 minutes
- reconcile: every 30 minutes
- housekeeping: daily at 03:00 India time

Vercel calls them with `Authorization: Bearer <CRON_SECRET>`, and the app rejects any call without it.

- Vercel → project → **Settings → Cron Jobs** lists them after the first production deploy. You can see
  each run there and in Admin › Jobs.
- Staging runs them too (its own `CRON_SECRET`). If you don't want staging to send emails, turn its jobs
  off with the **Disable Cron Jobs** switch in that project.

## 11. Monitoring

### Errors (Sentry)
- With `SENTRY_DSN` set, server errors (pages, APIs, server actions, jobs) go to Sentry, tagged
  `staging` or `production`.
- No customer details are sent: request bodies, cookies, headers, emails, phones, addresses and guest order
  tokens are removed first (`src/lib/sentry.ts`).
- Browser-only errors aren't reported. That's deliberate: the browser SDK would slow every page.
- Sentry → **Alerts**: create "a new issue is seen" → email you, for the production environment.

### Uptime
Create a monitor for `https://<domain>/api/health` every 1–5 minutes, alerting you by email or SMS. Use
either Sentry → Uptime (1 free monitor) or UptimeRobot (free). The endpoint returns 200 when the site and
database work and 503 when they don't.

### Logs
Vercel → project → **Logs** shows the last day on Pro. Admin › Emails keeps the email log, Admin › Jobs
the job runs, and Admin › Audit log every admin change.

### Database backups (automatic and daily)
1. **Point-in-time history** (automatic): Neon Launch keeps 7 days. You can restore to any second in that
   window.
2. **Daily snapshots**: Neon → production project → **Backup & Restore → Schedule** a daily snapshot,
   keeping 14 days (Launch plan; about $0.09/GB-month).
3. **Weekly off-site copy** (you, recommended):
   1. Neon → Connect → copy the direct URL.
   2. On your computer, with PostgreSQL tools installed: `pg_dump "<direct URL>" -Fc -f modern-closet-YYYY-MM-DD.dump`
   3. Keep the file somewhere private and encrypted (it contains customer data). Delete copies older than
      3 months.

### Restore procedure (practise it once before launch, on staging)
1. **Decide the time** to go back to (for example "today 14:05 IST, before the bad import"). Convert it
   to UTC for Neon: IST − 5:30.
2. **Look before you restore.** Neon → project → Branches → **Create branch**, choose "past point in time"
   and enter that time. If your console doesn't offer it, use **Backup & Restore → Time Travel** to run
   read-only queries at that time. Connect Prisma Studio to the new branch's URL and confirm the data looks
   right. Production is not touched.
3. **Restore.** Choose one of these:
   - **A, simplest:** Neon → production branch → Backup & Restore → **Restore from history** at that time.
     Neon saves the current state first as a branch named `…_old_<time>`, so you can undo. Connections
     drop briefly; the connection string doesn't change.
   - **B, from a snapshot:** Backup & Restore → snapshot → Restore.
   - **C, from your weekly file:** `pg_restore --clean --no-owner -d "<direct URL of an empty branch>" modern-closet-….dump`,
     then point `DATABASE_URL` at that branch and redeploy.
4. **After any restore:** check Admin › Payment issues and Razorpay's dashboard for payments made after
   the restore point. Those orders are no longer in the database, so contact each customer or refund
   them. Then run Admin › Jobs → reconcile.
5. **Write down** what happened and how long it took.

## 12. Rollback plan

### The new version is broken
1. Vercel → production project → **Deployments** → choose the last good deployment → **⋯ → Instant
   Rollback**.
   - The domain switches at once.
   - Environment variables are unchanged.
   - Cron jobs go back to that version's schedule.
2. After a rollback, Vercel **stops** putting new pushes live until you undo it:
   1. Fix the bug and push.
   2. Check the fix on staging.
   3. Press **"Undo rollback" / promote** on the new deployment.
3. The database is **not** rolled back. That's fine, because migrations only add things (step 6).

### A migration fails halfway
1. **Stop:** don't deploy the new version to production (or roll it back as above).
2. **Read the error:**
   ```
   npm run env -- production npx prisma migrate status
   ```
   It shows the failed migration.
3. **Most migrations run in one transaction,** so a failure leaves the database unchanged. In that case:
   1. Fix the migration.
   2. Mark the failed attempt as rolled back:
      ```
      npm run env -- production npx prisma migrate resolve --rolled-back <migration_folder_name>
      ```
   3. Run `migrate deploy` again.
4. **If part of it was applied** (Prisma says so), either:
   - finish or undo that part by hand (ask a developer), then mark it with
     `migrate resolve --applied <name>` or `--rolled-back <name>`;
   - or **restore** the database to just before the migration (step 11), then
     `migrate resolve --rolled-back <name>`.
5. **Always** run a migration on staging first. Most problems show up there.
