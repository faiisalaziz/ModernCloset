# Modern Closet

Online store for Modern Closet (men's fashion, India). Next.js 16 + TypeScript, PostgreSQL (Neon) with Prisma 7, Auth.js v5.
Project rules for contributors (and Claude) are in [CLAUDE.md](CLAUDE.md).

## First-time setup

1. **Install** (Node 20+):
   ```powershell
   npm install
   ```
2. **Database for development:** no account needed. In its own terminal, leave this running:
   ```powershell
   npm run db:local
   ```
   It runs PostgreSQL 18 on `localhost:5433` with data in `%LOCALAPPDATA%\modern-closet\pgdata`
   (outside OneDrive), and creates `modern_closet` and `modern_closet_test`. Your `.env` points at it
   (`LOCAL_DB_PASSWORD`, `DATABASE_URL`, `DIRECT_URL`, `TEST_DATABASE_URL`). For the live site, use Neon instead.
3. **Environment:** copy `.env.example` to `.env` and fill it in:
   - `DATABASE_URL`: Neon pooled connection (host contains `-pooler`)
   - `DIRECT_URL`: Neon direct connection (pooling off), used for migrations
   - `TEST_DATABASE_URL`: a separate Neon branch (e.g. `test`), pooling off, used only by tests
   - `AUTH_SECRET`: generate with `npx auth secret`
   - `APP_URL`: `http://localhost:3000` locally, your domain in production
   - `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`: optional, enables "Continue with Google"
   - `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET`: product image uploads
4. **Create the database tables and default settings:**
   ```powershell
   npm run db:migrate
   ```
   ```powershell
   npm run db:seed
   ```
5. **Create the first admin** (see below), then start the site:
   ```powershell
   npm run dev
   ```
   Open http://localhost:3000, and http://localhost:3000/admin for the admin portal.

## Creating admins and staff

```powershell
npm run create-admin
```

It asks for the email, an optional name and a password (hidden while you type).
Leave the password empty to get a one-time "set your password" link instead (valid 1 hour).

- Pass the email directly: `npm run create-admin -- you@example.com`
- Add a staff member instead of an admin: `npm run create-admin -- helper@example.com --staff`
- No terminal (e.g. on a server)? Set `ADMIN_EMAIL`, `ADMIN_NAME` and `ADMIN_PASSWORD` as environment
  variables and run the same command. **Remove `ADMIN_PASSWORD` afterwards.**

Running it for an existing account promotes that account (and unblocks it). Every run is recorded in the audit log.

| Role | Can do |
|---|---|
| ADMIN | Everything |
| STAFF | Dashboard, products, categories, inventory, orders, returns, reviews, view customers. **Not** settings, coupons, refunds, customer data export, staff management or the audit log. |

The full map is in `src/lib/permissions.ts`.

## Everyday commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the site at http://localhost:3000 |
| `npm run build` / `npm start` | Production build / run it |
| `npm run lint` · `npm run typecheck` | Code checks |
| `npm test` | All tests (unit + database) |
| `npm run test:unit` | Tests that need no database |
| `npm run db:migrate` | Apply / create database migrations |
| `npm run db:seed` | Add missing default settings, categories and colours (never overwrites) |
| `npm run db:studio` | Browse the database in your browser |
| `npm run job:expire-orders` | Expire unpaid orders now (asks Razorpay first) |
| `npm run job:reconcile` | Reconcile orders with Razorpay now |
| `npm run job:housekeeping` | Delete old guest carts, expired tokens, old webhook records now |
| `npm run db:reset` | **Wipes** the dev database and re-applies everything |

In development, emails (verification, password reset) are printed in the terminal running `npm run dev`.

## Storefront

| Page | What it shows |
|---|---|
| `/shop` | Every visible product |
| `/shop/<category-slug>` | One category and its subcategories (e.g. `/shop/jackets`) |
| `/search?q=…` | Search results (typo-tolerant: "jaket" finds jackets) |
| `/product/<slug>` | Product page: photos, sizes, pincode check, size guide, back-in-stock alerts |
| `/cart` | The bag (also a slide-out drawer from the bag icon in the header) |
| `/checkout` | Contact, address (pincode checked live), totals with GST, place order |
| `/account` | Customer account: orders (with cancel and tracking), addresses, profile, delete account |
| `/track` | Guest order tracking (order number + email or phone; status only) |
| `/order/<number>` | The order (owner, or a guest with the secret link), with **Pay** / **Retry payment** via Razorpay |

- Shoppers only ever see products that are **Published**, whose launch date has passed, and whose category (and its parents) is active.
- Filters and sort live in the URL (`/shop/tees?size=M&color=navy&max=1500&sort=price_asc`), so links can be shared.
- Lists are cached; saving anything in the admin refreshes them at once, and scheduled launches appear within a minute.
- Drafts, archived and not-yet-launched products are a 404 for shoppers. Staff with product access can open them to preview.
- The pincode box checks **Admin › Pincodes**; the delivery estimate uses the `shipping.deliveryDaysMin` / `shipping.deliveryDaysMax` settings (3–7 days by default).
- Checkout needs **Admin › Settings › Business state** (for CGST/SGST vs IGST) and at least one pincode in
  **Admin › Pincodes**. Unpaid orders hold stock for `orders.expiryMinutes` (default 30).
- Cart: at most `cart.maxQtyPerItem` (default 5) of one item. Guest carts are kept 30 days.
- Set `APP_URL` in `.env` to the real site address in production: canonical links and breadcrumbs use it.

## Payments: Razorpay test mode

### 1. Keys
1. Razorpay Dashboard → switch to **Test Mode** (toggle at the top).
2. **Account & Settings → API Keys → Generate Test Key.**
3. In `.env` (never commit it):
   ```
   RAZORPAY_KEY_ID="rzp_test_..."
   RAZORPAY_KEY_SECRET="..."
   NEXT_PUBLIC_RAZORPAY_KEY_ID="rzp_test_..."   # same as RAZORPAY_KEY_ID
   RAZORPAY_WEBHOOK_SECRET="any long random string you choose"
   ```
   Restart `npm run dev`. Live keys (`rzp_live_…`) are refused on purpose.

### 2. Webhooks on your computer
Razorpay must reach your local server, so open a public tunnel to port 3000 (either tool works):
```
cloudflared tunnel --url http://localhost:3000
ngrok http 3000
```
Copy the `https://…` address it prints. In the dashboard (Test Mode): **Account & Settings → Webhooks →
Add New Webhook**:
- URL: `https://<your-tunnel>/api/webhooks/razorpay`
- Secret: the same value as `RAZORPAY_WEBHOOK_SECRET`
- Events: `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`

The tunnel address changes each time you start it (unless you set up a named tunnel), so update the webhook URL then.
Payments still work without the webhook (the browser verify call confirms them); the webhook covers closed tabs,
failures, late payments and refunds.

### 3. Test payment details (from Razorpay's docs)
- **Cards that succeed:** Visa 4100 2800 0000 1007, Mastercard 5555 5100 0008 1006, RuPay 6527 6589 0000 1005.
  Any future expiry, any CVV. On the test bank page, an OTP of 4–10 digits succeeds; fewer than 4 fails.
- **Cards that fail:** e.g. Visa 4100 2800 0006 0003 (card declined), 4100 2800 0008 0001 (insufficient funds).
  See https://razorpay.com/docs/payments/payments/test-card-details/
- **UPI:** `success@razorpay` succeeds, `failure@razorpay` fails.
  (Razorpay notes that cancelling a UPI payment in test mode counts as success.)
- **Netbanking / wallets:** pick any; Razorpay shows a page where you choose Success or Failure.

### 4. Where to look
- Order page: Paid, with the invoice number (`MC/26-27/000001`).
- Admin › Payment issues: anything that needs a person (wrong amount, unknown order, late payment refunded,
  failed refund).
- The dev server log prints the confirmation and refund emails.

## Orders (admin)

**Admin › Orders** (`/admin/orders`, STAFF and ADMIN):
- Tabs and filters by status and date (India time), search by order number, email, phone, name, invoice number
  or AWB, sortable columns, and **Export CSV** of the current filters (up to 10,000 orders; recorded in the audit log).
- Order page: items with HSN and GST, customer and address, payments and refunds, full history, internal notes
  (staff only), **Packing slip** (printable, no prices) and **Invoice PDF**.
- Status buttons show only the changes allowed from the current status (`src/lib/orders/status.ts`):
  Start packing → Mark shipped (courier + AWB required; the customer gets an email with a tracking link) →
  Mark delivered; returns: Return requested → Return received (optionally back into stock) or Reject return.
- **Cancel**: unpaid orders release their held stock; paid orders put the stock back (RETURN movements) and open a
  refund request. Admins can tick "Refund the full amount now".
- **Refunds (admins only)**: full or partial, never more than was paid minus earlier refunds (checked on the
  server). Each refund goes to Razorpay at once; a failure is shown and listed in **Payment issues**.
- Customers download their GST invoice from **Account › Orders**; guests from their order link. Invoices exist
  once the payment is confirmed.

**Before going live:** every product needs an **HSN code** (Products › edit › GST and HSN; required to publish).
The products list warns about published products without one. Optional setting: **Settings › Tax › Charge GST
on shipping** (off by default; ask your CA).

## Inventory, dashboard and reports

- **Admin › Inventory** (STAFF and ADMIN): every variant with stock, reserved (held by unpaid orders) and available;
  tabs for low and out of stock; search by SKU. **Adjust** adds or removes units with a reason (restock, damaged,
  correction, store transfer); **History** shows every movement and lets you set a cost price.
  **Bulk update (CSV)**: `sku` + `quantity` (set) or `change` (+/−), optional `reason` and `cost`; preview, error
  report, then apply (all rows or none). The low-stock level is in **Settings › Orders**.
- **Dashboard**: orders to ship, low stock, payment failures and return requests for everyone; admins also see net
  sales (today, 7 and 30 days), average order value, top products and a 30-day chart.
- **Admin › Reports** (admins only): sales by day, by product, by category, GST summary (by rate, CGST/SGST/IGST),
  refunds, stock valuation. Date filters are India days; every report has **Export CSV**.
- **What counts as a sale:** paid orders (on the day they were paid, India time) minus refunds that Razorpay
  processed (on the day they were processed). Unpaid orders and pending refunds never count.

## Returns and size exchanges

Customers see **Return or exchange** on a delivered order for 7 days (Settings › Returns and exchanges): they pick
items and quantities, a reason, optional photos (needs Cloudinary), and a refund or a different size (only sizes in
stock are offered). Guests use their order link. Final-sale products or categories (tick box on the product or
category) can't be returned.

**Admin › Returns**: approve (we pick it up, or the customer ships it) or reject with a reason → mark received and
inspect each item (restock or write off) → for a refund, an admin refunds through Razorpay exactly what was paid for
those items (shipping too only if you tick "Refund the shipping charge" in Settings and the whole order came back);
for an exchange, the new size is held from approval and a free replacement order (`kind: exchange`) appears in Orders,
ready to pack and ship as usual. The customer gets an email at each step.

**GST credit notes are not generated yet.** Ask your CA whether refunded returns need a credit note (usually yes,
Section 34 CGST Act, own number series, reported in GSTR-1) and how same-price exchanges should be treated. The data
needed (taxable value and GST per returned item) is already stored.

## Automated tests and CI

| Command | What it runs | Needs |
| --- | --- | --- |
| `npm run test:unit` | pure logic, seconds | nothing |
| `npm test` | unit + database tests | `TEST_DATABASE_URL` (a separate database) |
| `npm run test:coverage` | the same, plus a coverage report of the money code in `coverage/` | same |
| `npm run e2e` | end-to-end journeys in a real browser (desktop, plus phone size for the shopping path) | local Postgres (`npm run db:local`) and Chrome |
| `npm run e2e:quick` | the same without rebuilding (after the first `npm run e2e`) | |
| `npm run e2e:ui` | Playwright's visual runner, to watch or debug a journey | |

How the end-to-end tests work:
- They use their own database, `modern_closet_e2e`, on your local Postgres. It's created, wiped and filled
  with test data every run (`e2e/setup/`). It refuses any database not named `*_e2e` on localhost.
- **Razorpay and Cloudinary are faked** (`e2e/fakes/`): no network, no keys. The fake checkout window has
  Pay / Fail / Close buttons, and the fake sends signed webhooks like Razorpay. Emails are written to
  `.e2e/emails.jsonl` instead of being sent.
- The app is built into `.next-e2e` with test settings, so your normal build isn't touched.
- When a test fails: `npx playwright show-report` (screenshots, traces you can step through).

**CI** (`.github/workflows/ci.yml`) runs on every push and pull request once the code is on GitHub:
lint, typecheck, unit tests, database tests with coverage, build, then the end-to-end suite. Failures
upload the Playwright report and traces as an artifact. It needs no secrets.

What automation can't check (real phones, email apps, the Razorpay dashboard, invoices) is in
[MANUAL-QA.md](MANUAL-QA.md).

## Speed and accessibility checks

Lighthouse (mobile) on home, shop, a product, bag and checkout, against a local production build:

```
npm run build
npm run start -- --port 3100
npm run perf:audit                      # 3 runs per page, median; reports in .perf/latest/
PERF_LABEL=after PERF_RUNS=1 npm run perf:audit
```

Set `ALLOW_INDEXING=true` for both commands if you want SEO scored as on the live site (local builds are
noindex on purpose). Open a saved report at https://googlechrome.github.io/lighthouse/viewer/.

## Deploying

See [DEPLOY.md](DEPLOY.md) (hosting, environments, every variable, migrations, DNS, backups, rollback),
[RUNBOOK.md](RUNBOOK.md) (when something breaks) and [GO-LIVE-CHECKLIST.md](GO-LIVE-CHECKLIST.md).

## Security

See [SECURITY.md](SECURITY.md): how the shop is protected, the December 2026 audit findings, and the
**before-going-live checklist** (new production secrets, email provider, Vercel preview protection, backups).

## Content pages, contact, stores and SEO

- **Pages:** About, Contact, FAQ, Find a store (`/stores`) and the policies: shipping, returns, cancellations,
  privacy, terms. They quote real numbers from **Settings** (return window, shipping fee, delivery days, business
  details), and the new **Settings › Contact and legal** fields (customer care email/phone/hours, Instagram,
  grievance officer). Anything still missing shows as a yellow **TODO** on the page. Search the code for `<Todo>`.
- **The legal text is a starting draft, not legal advice.** Have a lawyer review the privacy policy, terms and
  refund wording (DPDP Act 2023, Consumer Protection E-Commerce Rules 2020, IT Act) before launch, and update
  `POLICIES_UPDATED` in `src/lib/content/pages.ts` whenever the wording changes.
- **Contact form → Admin › Messages** (admins and staff): reply from your own mailbox, then mark handled. Admins
  get an email for each message. Spam protection: hidden honeypot field plus 3 messages per email and 5 per IP an
  hour. Handled messages are deleted after 180 days.
- **"Join the list" → Admin › Newsletter** (admins): sign-ups are stored with the exact consent wording and time,
  exportable as CSV. **Nothing is emailed to them yet.** Any future mailing must include an unsubscribe link.
- **Admin › Stores** (admins): add shops with address, hours, phone and an optional map link.
- **SEO:** `/sitemap.xml` (visible products and categories plus the content pages), `/robots.txt`, canonical URLs,
  noindex on private pages and filtered listings, Organization/WebSite structured data, favicon and share image.
  **Indexing is off unless `ALLOW_INDEXING=true`**: set it only on the live production deploy.
- **No cookie banner:** the site sets only essential cookies, explained in the privacy policy. Add a consent
  banner before adding any analytics or advertising pixels.

## Reviews, wishlist, homepage and launches

- **Reviews**: a customer can review a product once its order is delivered (one review per product, editable; an
  edit goes back for approval). Nothing shows until someone with `reviews.manage` approves it in **Admin › Reviews**
  (hiding needs a reason). Cards and product pages show stars, the product page a 5-to-1 breakdown and a fit summary
  (from 3 answers). Review rich results (JSON-LD) appear only when there are approved reviews.
- **Wishlist**: the heart on cards and product pages. Guests' hearts live in their browser and are added to their
  account when they log in. Logged-in customers see **Account › Wishlist** (up to 100 products).
- **Homepage** (**Admin › Homepage**, admins): announcement bar (shown on every shop page; `{freeShippingFrom}` becomes
  the free-shipping amount), hero text and button (the puffer always stays) and the four collection tiles, each with
  optional start/end times in India time. With nothing live, the original homepage shows. Changes appear within a minute.
- **Coming soon**: give a product a future launch date and time and tick **Show before launch as Coming soon**. It
  then appears with a badge and countdown but can't be bought until the launch time; shoppers can ask to be emailed
  when it launches (the back-in-stock email, sent within a minute or two of launch).

## Coupons

**Admin › Coupons** (admins): create codes with a percentage (optionally capped) or a flat amount off, a minimum
order, start and end dates (India time), a total limit and a per-customer limit, "first order only", the categories
(including their subcategories) or products they apply to, and "exclude items already on sale". Pause, resume,
delete (or archive, once used). Shoppers apply a code in the bag; every rule is checked on the server in the bag,
on the checkout page and again when the order is placed, with a clear message (expired, minimum not met, fully
used, already used, doesn't apply to these items…).

How the numbers work:
- The minimum order is checked on the bag subtotal before the discount. Free shipping uses the amount after the
  discount. Shipping is never discounted.
- The discount is split across the eligible lines in proportion to their amounts; leftover paise go to the lines
  with the largest remainders, so the line discounts always add up exactly. GST is worked out on each line after
  its discount (and the GST slab uses the price per piece after the discount).
- An unpaid order holds one use of its coupon until it is paid (then it counts as redeemed) or it expires or is
  cancelled (then the use is free again). Two shoppers going for the last use at the same moment can't both get it.
- The discount shows in the bag, at checkout, on order pages, on the GST invoice (a Discount column) and in emails.

## Email (Resend)

Every email (sign-up, password reset, order confirmation, payment failed, shipped, delivered, cancelled, refund,
back in stock, and store alerts for admins) is **queued** in the database and sent in the background, with
retries. If Resend is down, checkout and payments still work; the emails go out when it's back. Each email is
sent once: the same event never emails the same person twice. See every email, its status and retries in
**Admin › Emails** (admins), where failed emails can be retried. In development, the same page links to a
preview of every template with sample data. Only transactional (service) emails are sent: no marketing.

**Set up Resend (once):**
1. Create an account at resend.com → **API Keys** → create a key with *Sending access*. Put it in `.env` as
   `RESEND_API_KEY` (and in your host's environment variables). Never share it.
2. **Domains → Add domain.** Use a subdomain just for these emails, e.g. `mail.yourdomain.in`, so your main
   domain's reputation (and any future marketing mail on another subdomain) stays separate.
3. Resend shows DNS records. Add them at your domain registrar / DNS host exactly as shown:
   - **SPF**: a `TXT` record (and an `MX` record) on the `send.mail…` name Resend gives. It lets Resend send for you.
   - **DKIM**: a `TXT` record named like `resend._domainkey.mail…`. It signs every email so it can't be forged.
   - **DMARC**: add a `TXT` record named `_dmarc.yourdomain.in` with
     `v=DMARC1; p=none; rua=mailto:you@yourdomain.in`. After a few weeks of clean reports, change `p=none` to
     `p=quarantine`.
4. Press **Verify** in Resend (DNS can take minutes to hours).
5. In `.env`: `EMAIL_PROVIDER="resend"`, `EMAIL_FROM="Modern Closet <orders@mail.yourdomain.in>"` (must be on the
   verified domain) and, optionally, `EMAIL_REPLY_TO="support@yourdomain.in"` so replies reach a real inbox.
6. Restart the app and sign up with your own email to test. Check **Admin › Emails**: the email shows as *sent*.

**Store alerts** (new paid order, low stock, payment problems) go to the addresses in **Settings › Store alert
emails**, or to every admin when that's empty. Emails are sent by the `send-emails` job every minute (also
triggered right after each event); on Vercel Hobby, schedule `/api/cron/send-emails` every minute on cron-job.org
like the other jobs.

## Background jobs

| Job | Schedule | What it does |
|---|---|---|
| Expire unpaid orders | every 5 min | Asks Razorpay first; marks paid if a payment went through, otherwise cancels and releases the held stock |
| Reconcile payments | every 30 min | Fixes orders Razorpay shows as paid that we still have as unpaid; reports paid orders Razorpay doesn't confirm (Admin › Payment issues) |
| Send emails | every minute | Sends queued emails and retries (1, 5, 15, 60, 180, 360 min; then *failed*); queues back-in-stock emails |
| Housekeeping | daily 03:00 IST | Deletes guest carts > 30 days, expired login tokens, processed webhook records > 90 days, old job logs |

All three are safe to run at the same time as each other or as themselves. See runs and press **Run now** in
**Admin › Jobs** (admins only).

**Set `CRON_SECRET`** in `.env` (and in your host's environment variables) to a long random string:
```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

**Scheduling, recommended:** deploy on **Vercel Pro**. `vercel.json` already lists the three jobs and Vercel
sends the secret automatically. On Vercel **Hobby**, cron jobs run at most once a day, so instead use
**cron-job.org** (free): create three jobs calling `https://<your-site>/api/cron/expire-orders` (every 5 min),
`/api/cron/reconcile` (every 30 min) and `/api/cron/housekeeping` (daily), each with the header
`x-cron-secret: <your CRON_SECRET>`. Remove the `crons` list from `vercel.json` in that case.

