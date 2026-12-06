# Deploying on Netlify (free plan) + Neon (free) + Cloudflare DNS

This is the setup actually used for **moderncloset.in**. `DEPLOY.md` describes the Vercel option and has the
background (migrations, backups, rollback); everything here is Netlify-specific. Do the steps in order.
Never paste a secret into chat, git, screenshots or a ticket: type it straight into Netlify / Neon / your
own `.env.production.local`.

## 0. How it fits together

| Piece | Where | Notes |
| --- | --- | --- |
| Website + API (Next.js) | Netlify, functions in **US East (Ohio)** | Free plan can't change the region |
| Database | Neon, **AWS US East 2 (Ohio)** | Next to the functions: each page makes many queries |
| Images | Cloudinary | Already set up |
| Email | Resend | Needed before the site will start (see 2) |
| Scheduled jobs | Netlify Scheduled Functions (`netlify/functions/cron-*.mts`) | Replace the crons in `vercel.json` |
| Domain, DNS, SSL | Cloudflare (free) | Netlify issues the site's certificate |

**Credits (free plan: 300/month, hard limit; at 0 the site shows "Site not available" until next month):**
each production deploy = 15 credits, so push to `main` in batches (about 20 deploys/month at most). Deploy
previews and branch deploys cost 0. The 4 scheduled jobs use roughly 15–20 credits/month. Check usage in
Netlify › Team › Billing › Usage now and then.

## 1. Neon database (Ohio)

1. Neon › **New project** › name `modern-closet`, Postgres version as offered, region **AWS US East 2 (Ohio)**.
2. **Connect** › copy two connection strings into a private note (not chat):
   - **Pooled** (host contains `-pooler`) → becomes `DATABASE_URL`
   - **Direct** (pooling switched off) → becomes `DIRECT_URL`
3. Both must end with `?sslmode=require` (Neon adds it).

## 2. Keys to get before importing the site

| You need | Where |
| --- | --- |
| Razorpay **test** keys | Razorpay Dashboard › switch to **Test mode** › Account & Settings › API Keys › Generate |
| Resend API key | resend.com › sign up (free) › API Keys › Create (permission: Sending access) |
| Cloudinary keys | Cloudinary Console › Settings › API Keys (the same ones as on your computer) |
| `AUTH_SECRET` | on your computer: `npx auth secret` (copy the value it prints) |
| `CRON_SECRET` | on your computer: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| Razorpay webhook secret | you make it up (a long random string, e.g. run the CRON_SECRET command again); used in step 6 |

## 3. Import the site into Netlify

1. Netlify › **Add new project › Import an existing project › GitHub** › authorise › pick
   `faiisalaziz/ModernCloset`.
2. Branch to deploy: **main**. Netlify reads `netlify.toml` (build command, Node 24, functions); leave the
   build fields as they are.
3. Before the first deploy, add the environment variables (step 4). If Netlify starts a deploy right away
   and it fails, that's expected: add the variables, then **Deploys › Trigger deploy › Deploy site**.
4. **Project configuration › Build & deploy › Branches and deploy contexts › Configure**:
   - Branch deploys: **Deploy only the production branch**
   - Deploy Previews: **Don't deploy pull requests** (they would share the live database's settings)

## 4. Environment variables (Netlify)

Netlify › **Project configuration › Environment variables › Add a variable** › "Add a single variable".
For **every** variable: Scopes = **All scopes**, Deploy contexts = **Production only** ("Different value for
each deploy context" → fill only Production). Mark keys/secrets as **Contains secret values** where offered.

| Name | Value | Where it comes from |
| --- | --- | --- |
| `APP_ENV` | `production` | type it |
| `APP_URL` | `https://moderncloset.in` | no trailing slash |
| `ALLOW_INDEXING` | `true` | Production only, so previews are never indexed |
| `DATABASE_URL` | pooled string | Neon (step 1). Also used during the build (pages read settings) |
| `DIRECT_URL` | direct string | Neon (step 1). Used by `prisma migrate deploy` in each production build |
| `AUTH_SECRET` | random, 32+ chars | step 2 |
| `CRON_SECRET` | random, 64 hex chars | step 2. The scheduled functions send it to the cron routes |
| `RAZORPAY_KEY_ID` | `rzp_test_…` | Razorpay test mode |
| `RAZORPAY_KEY_SECRET` | test secret | Razorpay test mode |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | same as `RAZORPAY_KEY_ID` | the only value the browser sees |
| `RAZORPAY_WEBHOOK_SECRET` | your made-up secret | step 2 / step 6 |
| `PAYMENTS_MODE` | `test` | change to `live` only on launch day with live keys (GO-LIVE-CHECKLIST.md) |
| `CLOUDINARY_CLOUD_NAME` | | Cloudinary |
| `CLOUDINARY_API_KEY` | | Cloudinary |
| `CLOUDINARY_API_SECRET` | | Cloudinary |
| `EMAIL_PROVIDER` | `resend` | type it |
| `RESEND_API_KEY` | `re_…` | Resend |
| `EMAIL_FROM` | `Modern Closet <orders@mail.moderncloset.in>` | must be on a domain verified in Resend (step 8) |
| `EMAIL_REPLY_TO` | optional, your support address | |
| `SENTRY_DSN` | optional | Sentry › project › Client Keys |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | optional | Google login; redirect URI `https://moderncloset.in/api/auth/callback/google` |

**Never set on Netlify:** `TEST_DATABASE_URL`, `LOCAL_DB_PASSWORD`, `ADMIN_*`, `STAGING_PASSWORD`,
`RAZORPAY_API_URL`, `CLOUDINARY_API_URL`, `EMAIL_CAPTURE_FILE`, `NEXT_DIST_DIR`.
Netlify sets `URL`, `CONTEXT` and `NODE_VERSION` itself; don't add them.

If the site shows an error after a deploy, open **Logs & metrics › Functions › ___netlify-server-handler**:
the startup check (`src/lib/env.ts`) prints exactly which variable is missing (names only, never values).

## 5. First data in the new database (from your computer, once)

The first production build creates all tables (`prisma migrate deploy`). Then add the settings and the first
admin from your computer:

1. Create `.env.production.local` in the project folder (git-ignored) with three lines:
   `APP_ENV="production"`, `DATABASE_URL="<pooled>"`, `DIRECT_URL="<direct>"`.
2. `npm run env -- production npm run db:seed` (adds store settings; type `production` when asked)
3. `npm run env -- production npm run create-admin` (asks for your admin email, name and password)
4. Log in at `https://moderncloset.in/login`, then Admin › Settings: business name, GSTIN, state, address.
5. Products: add them in Admin, or import a photo batch with
   `npm run env -- production npm run import:photos -- "<folder>"`, then
   `npm run env -- production npm run whiten:photos -- review "<out folder>" all`.

## 6. Razorpay webhook (test mode)

Razorpay (Test mode) › Account & Settings › Webhooks › Add new:
URL `https://moderncloset.in/api/webhooks/razorpay`, secret = your `RAZORPAY_WEBHOOK_SECRET`, events:
`payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`.

## 7. Domain: Netlify + Cloudflare

1. Netlify › **Domain management › Add a domain** › `moderncloset.in` › choose **external DNS** (not Netlify
   DNS). Add `www.moderncloset.in` too; make `moderncloset.in` the **primary** domain (www redirects to it).
   Netlify shows the target: your `<project>.netlify.app` name.
2. Cloudflare › moderncloset.in › **DNS › Records**:
   - **Delete** the 4 `A` records for `@` (185.199.108–111.153, old GitHub Pages).
   - **Delete** the `CNAME www → faiisalaziz.github.io`.
   - **Add** `CNAME` name `@` target `<project>.netlify.app`, Proxy status **DNS only** (grey cloud).
     (Cloudflare "flattens" a CNAME on the root, which Netlify supports.)
   - **Add** `CNAME` name `www` target `<project>.netlify.app`, **DNS only**.
   - **Keep** the `MX`, `TXT v=spf1 -all` and `TXT _dmarc` records exactly as they are.
3. Cloudflare › **SSL/TLS › Overview** › encryption mode **Full (strict)**.
4. Netlify › Domain management › HTTPS › **Verify DNS configuration**, then wait for "Your site has HTTPS
   enabled" (minutes to an hour).
5. Leave the records **grey (DNS only)**. Netlify already serves the site through its own CDN; turning the
   orange cloud on adds a second proxy that can break certificate renewal and adds little. Only revisit
   this if you need Cloudflare-only features later.
6. Remove the `CNAME` file from the repo later (GitHub Pages leftover; harmless).
7. `netlify.toml` redirects `moderncloset.netlify.app/*` to `moderncloset.in` (301), so only one address is
   ever indexed. Deploy previews have their own host and are not affected.

## 8. Email DNS (Resend): do this before relying on order emails

The current records say "this domain sends no email" (null MX, `v=spf1 -all`, DMARC `p=reject`). Plan:
send from the **subdomain** `mail.moderncloset.in`, so those three root records can stay as they are:

1. Resend › Domains › Add `mail.moderncloset.in` (region of your choice).
2. Resend lists 3–4 records (a DKIM `TXT` `resend._domainkey.mail`, an `MX` and an SPF `TXT` on
   `send.mail`, optionally a DMARC). Add each in Cloudflare exactly as shown, **DNS only**.
3. Resend › Verify. Emails then pass DKIM aligned with `mail.moderncloset.in`, so the root DMARC
   `p=reject` doesn't block them.
4. Only if you later want a real mailbox at `@moderncloset.in` (e.g. support@) do the root MX/SPF need
   changing; that's a separate step.

Until the domain is verified, emails wait in the outbox and are retried, then marked FAILED (Admin › Jobs).

## 9. Scheduled jobs

`netlify/functions/cron-*.mts` run only on the published production deploy (UTC times):

| Function | Schedule | Job |
| --- | --- | --- |
| `cron-send-emails` | every 5 min | email outbox safety net + retries (new emails go out immediately anyway) |
| `cron-expire-orders` | every 10 min | release stock held by unpaid orders |
| `cron-reconcile` | every 30 min | check payments against Razorpay |
| `cron-housekeeping` | `30 21 * * *` (03:00 India) | old carts, tokens, logs |

Test each with Netlify › Logs & metrics › Functions › the function › **Run now**; the log shows `HTTP 200`.
Admin › Jobs shows each run.

## 10. Test before calling it done

- [ ] `https://moderncloset.in/api/health` answers OK; the homepage, strips and product pages load
- [ ] Product images load (Cloudinary); `www` redirects to the root; the padlock shows a valid certificate
- [ ] Bag: add, change quantity, remove; search suggestions
- [ ] Sign up, verify email (needs step 8), log in, log out, password reset (this also proves argon2 works)
- [ ] Checkout with Razorpay **test** card; order becomes Paid (webhook and verify both); invoice PDF opens
- [ ] Order email arrives (step 8)
- [ ] Admin: dashboard, orders, change status to Shipped, refund (test mode), reports
- [ ] Scheduled functions: Run now on each → HTTP 200; Admin › Jobs shows the runs
- [ ] `robots.txt` allows indexing on moderncloset.in only
