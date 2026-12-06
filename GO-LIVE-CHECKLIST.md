# Go-live checklist

Tick each box in order. Steps marked **(live)** change something real: do them yourself, one at a time.
Details are in [DEPLOY.md](DEPLOY.md); problems in [RUNBOOK.md](RUNBOOK.md).

## A. Weeks before launch

- [ ] Vercel Pro team created, spending limit set (DEPLOY.md §1, §3)
- [ ] Neon production project in **AWS Singapore** on the **Launch** plan; staging project created (§3)
- [ ] Staging deployed with the password and test Razorpay keys; `/api/health` shows `{"ok":true}` (§5)
- [ ] Full test purchase on staging with a Razorpay test card/UPI:
  - [ ] the order shows PAID
  - [ ] the invoice opens
  - [ ] the confirmation email arrives (not in spam)
- [ ] On staging, test each flow:
  - [ ] cancel
  - [ ] a return with refund
  - [ ] an exchange
  - [ ] a coupon
  - [ ] a back-in-stock email
  - [ ] the contact form
- [ ] Restore procedure practised once on staging (§11); time it took: ______
- [ ] Legal pages reviewed by a lawyer; every yellow TODO on the policy pages filled in (search the code for `<Todo>`)
- [ ] CA has confirmed: GST rates/slabs, GSTIN, HSN codes, invoice format, return credit notes
- [ ] Admin › Settings complete: business name, address, GSTIN, state, contact, grievance officer, shipping, returns
- [ ] Real products added with photos, sizes, stock, HSN and size guides; nothing fake in production
- [ ] Staff accounts created (one per person, strong passwords); no shared logins

## B. Razorpay go-live

- [ ] **KYC complete and account activated**: Razorpay dashboard shows "Activated" (no pending documents)
- [ ] **Settlement bank account** verified in Razorpay → Settings → Bank account (name, account number, IFSC are right)
- [ ] Settlement schedule understood (usually T+2 working days) and noted for accounting
- [ ] Payment methods you want are enabled (UPI, cards, net banking, wallets); auto-capture is ON
- [ ] Website/business details in Razorpay match the live site (Razorpay checks the policy pages, contact page and prices)
- [ ] **(live)** Switch Razorpay to **Live Mode** → Account & Settings → API Keys → generate **live** keys. Copy the secret now; it's shown once.
- [ ] **(live)** Live Mode → Webhooks → Add:
  - URL `https://<domain>/api/webhooks/razorpay`
  - a NEW secret
  - events `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`
  - your alert email
- [ ] **(live)** In the production Vercel project, set:
  - `RAZORPAY_KEY_ID` = live key id
  - `NEXT_PUBLIC_RAZORPAY_KEY_ID` = the same
  - `RAZORPAY_KEY_SECRET` = live secret
  - `RAZORPAY_WEBHOOK_SECRET` = the live webhook secret
  - `PAYMENTS_MODE` = `live`
- [ ] **(live)** Redeploy production. Check the deployment starts; if not, its log lists what's wrong.

## C. Launch day

- [ ] Domain points at Vercel, `www` redirects to the main domain, the padlock shows (DEPLOY.md §7)
- [ ] Email DNS verified in Resend (SPF, DKIM, DMARC `p=none`) (§8)
- [ ] Production variables complete (§4):
  - `APP_ENV=production`
  - `APP_URL` = https main domain
  - `ALLOW_INDEXING=true`
  - no `STAGING_PASSWORD`
  - `SENTRY_DSN` set
- [ ] `npm run env -- production npx prisma migrate status` says "Database schema is up to date"
- [ ] First admin created; you can log in to `/admin` on the real domain
- [ ] Cron jobs listed in Vercel → Settings → Cron Jobs; Admin › Jobs shows runs within 5 minutes
- [ ] Uptime monitor on `https://<domain>/api/health` sending alerts to your phone/email
- [ ] Sentry alert "new issue in production" → your email
- [ ] Neon production: daily snapshot schedule on, 14 days kept; history window 7 days
- [ ] **(live) Real ₹1–₹50 payment:**
  - [ ] Make a cheap test product (or set a real one briefly to a low price).
  - [ ] Buy it with your own UPI or card.
  - [ ] The order shows **PAID** within a minute.
  - [ ] The confirmation email arrives.
  - [ ] The invoice PDF opens.
  - [ ] Razorpay → Live → Payments shows it **captured**.
  - [ ] Razorpay → Webhooks shows the delivery **200 OK**.
- [ ] **(live) Refund it:**
  - [ ] Admin › Orders → that order → Refund.
  - [ ] The refund shows in Razorpay → Refunds.
  - [ ] Within minutes the order shows the refund (`refund.processed` webhook).
  - [ ] The customer email arrives.
  - [ ] Restore the product's price or hide the test product.
- [ ] Google Search Console: add the domain, submit `https://<domain>/sitemap.xml`
- [ ] Keep `.env.production.remote` only on your own computer (or delete it); nothing secret in git or chat

## D. First 48 hours: what to watch

Check these **every 2–3 hours on day 1**, then **morning and evening on day 2**.

- [ ] **Sentry** (production): no new issues; read and resolve anything new
- [ ] **Admin › Payment issues**: empty, or each item handled
- [ ] **Razorpay → Payments vs Admin › Orders**: every captured payment has a PAID order (spot-check the newest 10)
- [ ] **Razorpay → Webhooks**: deliveries are 200; no failures or retries piling up
- [ ] **Admin › Jobs**: send-emails, expire-orders and reconcile all ran recently and succeeded
- [ ] **Admin › Emails**: nothing stuck in Queued; failures retried or explained
- [ ] **Uptime monitor**: no downtime alerts
- [ ] **Admin › Inventory**: low/out-of-stock as expected; reserved stock goes back down after unpaid orders expire
- [ ] **Vercel → Usage**: well inside the plan; no surprise spikes (bots)
- [ ] **Neon → Monitoring**: CPU and connections comfortable
- [ ] **Customer messages** (Admin › Messages, your inbox): reply within a day
- [ ] **Razorpay settlement** (day 2–3): the first settlement arrives in your bank account and matches Razorpay's report
- [ ] **End of day 2**: write down anything that went wrong and what you changed
