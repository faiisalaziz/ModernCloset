# Modern Closet: e-commerce store

Single-seller online clothing store with a minimal, high-street retail look (white, near-black, thin lines,
our own product photos). The design system is documented in `design-reference/README.md`.

## Business

- We sell: men's fashion only (jackets, tees, shirts, bottoms, accessories). Physical products only.
- Country: India. Currency: INR, always stored as **integer paise**, never floats.
  GST rates are integer basis points (`1200` = 12%).
- Payment gateway: Razorpay.
- Cash on Delivery: **not offered yet**, but the schema supports it (`Order.paymentMethod`,
  `ServiceablePincode.codAvailable`). Don't build COD flows until asked.
- Single seller: no multi-vendor. Roles: `CUSTOMER`, `STAFF`, `ADMIN`.
- The website has its own stock pool (`ProductVariant.stock`), separate from the physical stores.

## Stack

- **Next.js (App Router) + TypeScript** (strict mode)
- **PostgreSQL + Prisma** for data and migrations
- **Styling: plain CSS with design tokens** (`src/styles.css`: colours, type, radius, gutter) plus CSS Modules
  for components. No Tailwind: every module reads the same custom properties, and one styling system avoids
  conflicts.
- Tests: Vitest for unit and integration tests; Playwright for checkout end-to-end tests

### Design system (see `design-reference/README.md`)

- Layout follows the structure of a large high-street retailer (reference pages listed in `design-reference/README.md`),
  but every name, logo, photo, word, icon and line of code is our own. Never another brand's logo, name, photos,
  wording, icons or CSS.
- White background (`--bone`), near-black text (`--ink`), greys (`--mute`, `--line`, `--stone`, `--paper`). Red
  (`--sale`, #c0262d) ONLY for sale prices, "% off" and Sale labels; never on the logo, header or buttons.
  `--accent` is now neutral (ink) and kept only because many modules use the name.
- 1px borders, no shadows, 0–2px corners (`--radius`). Small type: 14px body, 13px cards and menus. Inter
  everywhere; Bodoni Moda (`--serif`) only for the home hero heading and wide editorial titles.
- Photos run edge to edge: listing grid (no gaps, 2:3 frames, `object-fit: contain` because our photos are cut-outs
  on white), product gallery (first photo large, then two per row), home rows and editorial blocks. Buttons: `.btn` (outline), `.btn--solid` (black, main action), `.text-link` (underlined editorial CTA).
- Header: `src/components/Nav.tsx` (server; categories with products from `getStoreMenu()`,
  `src/server/shop/menu.ts`) + `src/components/header/` (`HeaderShell` hides on scroll down, `MegaMenu` desktop,
  `MobileMenu` drill-down). Panels inside the header must stay `position: fixed` children: `HeaderShell` shows the
  header without a transform while the page is scroll-locked (a transformed ancestor would break them).
- Home: `HomeHero` (one full-width photo, heading + Shop now on it), `ProductRow` (New arrivals), `EditorialBlocks`,
  category `MarqueeStrip`s (`src/components/home/`). The `Newsletter` sits at the top of the footer on every page
  (source `footer`; field id `newsletter-email`). Only our own product photos; no stock/Unsplash imagery on the storefront.
- `body` uses `overflow-x: clip` (not hidden): hidden would make body a scroll container and break every sticky bar.

## Security and data rules (non-negotiable)

- **Never trust prices or totals from the browser.** The client sends only product/variant
  IDs and quantities; the server looks up prices and recalculates subtotal, shipping, tax,
  discounts and total every time.
- **All secrets live in `.env` only** (DB URL, payment keys, webhook secrets, auth secret).
  Never commit `.env`; keep an up-to-date `.env.example` with dummy values.
  Server-only secrets must never be exposed with a `NEXT_PUBLIC_` prefix.
- **Validate all input on the server** (Zod schemas on every API route and server action),
  even if the client already validated it.
- **Check roles on every admin API** and admin server action, on the server, not just by hiding UI.
- **Orders store snapshots**: copy product name, variant (size/colour), unit price, quantity,
  line total and the full shipping address into the order at checkout time. Orders never
  read live product prices or the user's current address afterwards.
- **Use DB transactions** (`prisma.$transaction`) for anything that changes an order and stock
  together: creating an order and reserving stock, cancelling and restocking, refunds.
  Never let stock go below zero.
- Payment success is confirmed only by the gateway's **server-side signature or webhook
  verification**, never by a redirect or client callback alone. Webhooks must be idempotent.

## Order statuses

`PENDING`, `PAID`, `PROCESSING`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `FAILED`, `REFUNDED`,
`RETURN_REQUESTED`, `RETURNED`

Every status change also writes an `OrderStatusHistory` row.

Keep the allowed transitions in one place (e.g. `src/lib/orders/status.ts`) and reject
any transition not listed there.

## Database

- Schema: `prisma/schema.prisma`. Client: import `db` from `src/lib/db.ts` (never `new PrismaClient()` elsewhere).
- Prisma 7 with the `pg` driver adapter. Generated client lives in `src/generated/prisma` (git-ignored, built on install).
- Development: local PostgreSQL via `npm run db:local` (port 5433, UTF-8). Production: Neon, with `DATABASE_URL` = pooled connection (app), `DIRECT_URL` = direct connection (migrations).
- Commands: `npm run db:migrate` (create/apply migrations), `npm run db:reset` (wipe dev DB), `npm run db:studio`.
- CHECK constraints (stock >= 0, price <= mrp, rating 1-5 ...) are hand-written at the end of the
  init migration. Keep them when editing; add new ones in new migrations with `--create-only`.
- Orders, payments, refunds and invoices are never deleted (FKs use `Restrict`). Products that have
  been sold are archived (`status = ARCHIVED`), not deleted.
- Order and invoice numbers come from the `Counter` table, bumped in the same transaction.

## Settings, GST and admin

- Store settings live in the `Setting` table. Read them only through `getSettings()` in
  `src/server/settings.ts` (typed, validated, with defaults). Add new keys there and in the seed.
  `npm run db:seed` adds missing settings without overwriting changed ones.
- GST: `src/server/tax/gst.ts`. Apparel GST depends on the price per piece **after discount**
  (setting `gst.slabs`, default 5% up to ₹2,500, 18% above). Never hard-code a GST rate;
  a product's `gstRateOverride` wins over the slabs.
- First admin: `npm run create-admin` (prompts, or ADMIN_EMAIL/ADMIN_NAME/ADMIN_PASSWORD; see README).

## Admin portal

- Blocking accounts: Admin › Customers (`customers.block`, ADMIN) via `setAccountBlocked` (`src/server/admin/customers.ts`):
  reason required and audited, bumps sessionVersion, never yourself or the last active admin.
- Permissions: `src/lib/permissions.ts` (`can(user, permission)`). ADMIN has all; STAFF has
  products, categories, inventory, orders, returns, reviews, customers.view. Add new permissions
  there, never check `role === 'ADMIN'` directly.
- **Every** admin page, route handler and server action starts with
  `requirePermission('<perm>')` (pages: `{ redirect: true }`). The layout gate is not enough.
- Menu: `src/app/admin/nav.ts` (items are hidden without permission; the page still checks).
- Every admin change writes `logAudit({ actor, action, entity, entityId, before, after, tx })`
  from `src/server/audit.ts`, inside the same transaction as the change when there is one.
  Secret-looking fields are redacted automatically.
- Reusable UI in `src/components/admin/`: `DataTable` (URL-driven sort/search/pages, server
  rendered), `ConfirmDialog`, `ToastProvider`/`useToast`, form `Fields`, `EmptyState`.
  Preview them at `/admin/ui-kit`.

## Tests

- `npm test` runs everything; `npm run test:unit` needs no database. `npm run test:coverage` for the money code.
- End-to-end: `npm run e2e` (Playwright, `e2e/`). Own database `modern_closet_e2e` (reset + `e2e/setup/fixtures.ts` each run),
  fake Razorpay/Cloudinary (`e2e/fakes/`) via `RAZORPAY_API_URL` / `CLOUDINARY_API_URL`, emails captured with
  `EMAIL_PROVIDER=capture`. These hooks only work with APP_ENV unset; deployed servers refuse to start with them.
  New journeys go in `e2e/specs/` (tag `@mobile` to also run at phone size). CI: `.github/workflows/ci.yml`.
- Database tests run only against `TEST_DATABASE_URL` (a separate Neon branch), never the dev
  database. Migrations are applied to it automatically before the tests run.

## Catalogue (products)

- All product/variant/image writes go through `src/server/catalog/products.ts` and `images.ts`;
  admin server actions (`src/app/admin/products/actions.ts`) only check `products.manage` and parse forms.
- Shared rules in `src/lib/catalog/` (used by browser and server): `validation.ts` (Zod),
  `variants.ts` (size × colour matrix), `sku.ts` (BRAND-CAT-COLOR-SIZE-NNN), `publish-rules.ts`,
  `image-rules.ts`. Money parsing/formatting in `src/lib/money.ts`.
- Stock edits are applied as a **change** (`increment`), never by overwriting, and every change
  writes a `StockMovement` in the same transaction.
- Saves use an `updatedAt` check: a stale form gets a conflict message, never overwrites.
- Publishing needs ≥1 image, ≥1 active variant and a size guide or `sizeGuideNote`.
- Products in any order can only be ARCHIVED. Removed variants with stock/history are deactivated.
- Images: browser uploads to Cloudinary with a server signature (`allowed_formats` jpg/png/webp);
  `attachImage` re-checks signature, folder, format and ≤5 MB with Cloudinary before saving.
  Copies share Cloudinary files; files are destroyed only when no ProductImage uses them.
- After catalogue changes call `revalidateCatalog(slugs)`; storefront queries should use the
  `catalog` and `product:<slug>` cache tags.

## Catalogue structure, settings and shipping

- Categories: `src/server/catalog/categories.ts`; tree rules (no loops, max 3 levels) in
  `src/lib/catalog/category-tree.ts`. Delete is blocked while it has products or subcategories.
  Dropdowns use `listCategoryOptions()` (tree order, indented labels).
- Slugs: `slugify` / `uniqueSlug` in `src/lib/slug.ts` (auto "-2", "-3" on clashes).
- Colours: `src/server/catalog/colors.ts` (names unique ignoring case; delete blocked while used).
- Size guides: tables in cm, `src/lib/catalog/size-guide.ts` (validation, cm→inches);
  delete blocked while products use a guide.
- Settings page (ADMIN): `src/server/settings-form.ts` validates (GSTIN checksum + state match via
  `src/lib/india.ts`) and audits each changed key with before/after.
- Pincodes (ADMIN, `settings.manage`): `src/server/shipping/pincodes.ts`; CSV via `src/lib/csv.ts` +
  `src/lib/shipping/pincode-csv.ts`, previewed and re-validated on import.
- New admin server actions start with `guardAction('<permission>')` from `src/server/admin/guard.ts`.
- Edit forms warn about unsaved changes with `useUnsavedChanges(dirty)`.

## Storefront (shop listing)

- Pages: `src/app/(shop)/` (`/shop`, `/shop/[categorySlug]`, `/search`), components in `src/components/shop/`.
- Visibility is one rule (`src/server/shop/visibility.ts`): PUBLISHED, `launchAt` null or past (or the product has
  `showBeforeLaunch`: shown as Coming soon, never buyable before `launchAt`), category and all its parents active. Every storefront query and API (`/api/search/suggest`) must use it; never return
  DRAFT or ARCHIVED products.
- Filter/sort state lives in URL params, parsed only by `parseShopQuery` and built by `shopHref`
  (`src/lib/shop/query.ts`). One variant must match size, colour, price and stock together.
- Listing + search SQL: `buildListingSql` in `src/server/shop/listing.ts` (values always as parameters).
  Search uses `pg_trgm` `word_similarity` (threshold `SEARCH_THRESHOLD`) over name, category and colours.
- Pages read through the cached wrappers in `src/server/shop/catalog.ts` (`unstable_cache`, tag `catalog`,
  60 s). Product images use `ProductImage` (next/image + Cloudinary loader, fixed 4:5 frame).
- Product page `/product/[slug]` (`src/server/shop/product.ts`): hidden products are a real 404; staff with
  `products.manage` see a noindex preview. Stock reaches the browser only as in / "Only N left" (N ≤ 5) / out
  (`src/lib/catalog/availability.ts`), never as numbers.
- Public storefront APIs: `/api/search/suggest`, `/api/products/cards` (recently viewed), `/api/shipping/pincode`
  (rate-limited). Back-in-stock requests: `src/server/shop/back-in-stock.ts` (Zod + rate limits).
- No `loading.tsx` above a page that can `notFound()`: streaming would send status 200 first. Stream inside the
  page with `<Suspense>` after the 404 checks instead (see the shop pages).

## Cart

- Logic: `src/server/cart/cart.ts` (add, set quantity, remove, clear, acknowledge, merge); the cart the shopper
  sees is built by the pure `buildCartView` in `src/server/cart/view.ts`. Totals always use live
  `ProductVariant.price`; `CartItem.priceSeen` only detects "price changed", `adjustedFrom` explains lowered quantities.
- APIs `/api/cart`, `/api/cart/items`, `/api/cart/items/[id]`, `/api/cart/acknowledge`, `/api/cart/coupon` go through `cartRoute`
  (`src/server/cart/http.ts`): rate limits, same-origin check for changes, JSON only, strict Zod bodies (any
  extra field such as `price` → 400).
- Guests: random `mc_cart` httpOnly cookie; only its SHA-256 hash is stored (`Cart.sessionId`). After login the
  first cart request merges the guest cart (sum, capped at free stock and `cart.maxQtyPerItem`).
- Checkout must be blocked while `cart.canCheckout` is false (unavailable, sold out, price changed, quantity lowered).
- Browser state: `src/lib/cart/store.ts` (optimistic, rolls back, syncs tabs). UI in `src/components/cart/`.
- Guest carts older than 30 days are deleted by the housekeeping job.

## Checkout and orders

- `/checkout` → `POST /api/checkout/quote` (totals for the page) and `POST /api/checkout/create-order`.
  Logic in `src/server/checkout/checkout.ts`; pure pricing (shipping order, GST per unit, CGST+SGST vs IGST,
  fingerprint) in `src/server/checkout/pricing.ts`; form rules in `src/lib/checkout/validation.ts`.
- Shipping: pincode's own charge, else free above `shipping.freeAbovePaise`, else the flat fee.
  GST rate: product `gstRateOverride`, else the slab for the price per piece. Business state (setting
  `business.state`) = shipping state → CGST + SGST (CGST rounded down), else IGST. Checkout refuses until
  `business.state` is set.
- create-order runs ONE transaction: lock the cart row, lock variant rows `FOR UPDATE` in id order, release
  expired reservations, re-price, compare with the shopper's quote fingerprint (409 PRICE_CHANGED → confirm),
  reuse an unexpired PENDING order for the same bag + details, release older PENDING orders of the bag,
  check free stock, `reservedStock += qty`, order number from Counter `order:<year>`, order + items with
  snapshots and tax parts, RESERVE movements (they record the change to reservedStock), first status row.
- Idempotency: `Order.idempotencyKey` (unique). Guests see their order via `/order/<n>?t=<token>`; the token
  is an HMAC of the order id with `AUTH_SECRET` (stable per order); only its SHA-256 is stored.
- Status changes only through `changeOrderStatus(tx, …)` (`src/server/orders/transitions.ts`), which checks
  `src/lib/orders/status.ts` and writes `OrderStatusHistory`. Releasing a reservation:
  `releasePendingOrder` (`src/server/orders/release.ts`).
- Unpaid orders expire after `orders.expiryMinutes` (see Background jobs).

## Payments (Razorpay; test mode except on production with PAYMENTS_MODE=live)

- Env: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (server only) and
  `NEXT_PUBLIC_RAZORPAY_KEY_ID` (= key id, the only one in the browser). `razorpayConfig()` accepts `rzp_live_` keys only when
  `livePaymentsAllowed()` (PAYMENTS_MODE=live AND APP_ENV=production AND a production build); everywhere else test keys only.
  Never log secrets; store payments only through `safePayment()` (no card/bank/UPI details).
- Code in `src/server/payments/`: `razorpay.ts` (fetch wrapper, `setGateway()` for tests), `signature.ts`
  (timing-safe HMAC hex), `create.ts`, `verify.ts`, `webhook.ts`, `confirm.ts`, `mark-paid.ts`, `refund.ts`,
  `invoice.ts`, `issues.ts`.
- An order becomes PAID ONLY via `markOrderPaid` (verify and webhook both call it through `confirmPayment`,
  which first checks Razorpay order id, INR and amount = Payment.amount = grandTotal). It locks the order row,
  is idempotent, converts reservedStock into a stock deduction with SALE movements, writes history, creates the
  invoice (Counter `invoice:<FY>`, `MC/26-27/000001`, max 16 chars) and removes the bought lines from the bag.
- Verify signs OUR stored razorpayOrderId (`order_id|payment_id`), then fetches the payment from Razorpay.
- Webhook: raw body + `X-Razorpay-Signature`; idempotent on `x-razorpay-event-id` (`WebhookEvent`); handles
  payment.captured, order.paid, payment.failed (never overrides a capture), refund.processed, refund.failed.
- Late payment (order CANCELLED after expiry): taken if every line is still free (CANCELLED → PAID), otherwise
  a full automatic refund (one Refund row under a Payment-row lock), customer email, `PaymentIssue`.
- Anything odd (amount/order mismatch, unknown order, failed refund or capture, double payment) goes to
  `flagPaymentIssue` → Admin › Payment issues. Never mark such payments paid.
- DB clocks: the local database runs in India time; don't compare app `Date`s with DB-default timestamps.
- No `loading.tsx` above pages that may `notFound()` (see Storefront); the order page is noindex and
  `referrer: no-referrer` so the guest token never leaks.

## Background jobs

- `src/server/jobs/`: `emails.ts` (every minute), `expire.ts` (every 5 min), `reconcile.ts` (every 30 min), `housekeeping.ts` (daily);
  `run.ts` (`runJob`, the `JOBS` list, JobRun log, skip if already running); `http.ts` (`cronAuthorized`).
- Routes `/api/cron/{send-emails,expire-orders,reconcile,housekeeping}` need `CRON_SECRET` as `Authorization: Bearer …`
  (Vercel Cron) or `x-cron-secret: …`. Schedule in `vercel.json`. CLI: `npm run job:<name>`.
- Every job must be idempotent and safe when runs overlap: guarded status changes, `FOR UPDATE SKIP LOCKED`.
  Expiry asks Razorpay first (`fetchOrderPayments`) and marks paid instead of releasing when a payment exists.
- Admin › Jobs (`jobs.manage`, ADMIN only) shows runs and has "Run now" (audited).
- Compare app `Date`s only with columns the app writes (expiresAt, paidAt, capturedAt, startedAt…), not with
  DB-default timestamps; for DB-written times (RateLimit.windowStart) compare in SQL with `now()`.

## Admin orders, refunds and invoices

- Service: `src/server/orders/admin.ts` (list/search/filters via `parseOrderListQuery` + `orderListWhere`, CSV export,
  `adminChangeOrderStatus`, `updateTracking`, `addOrderNote`). Actions in `src/app/admin/orders/actions.ts`.
- **Every staff status change goes through `adminChangeOrderStatus`**: it checks `STAFF_TRANSITIONS` (in
  `src/lib/orders/status.ts`, each with its permission), locks the order row, refuses stale forms (`from` must match),
  SHIPPED needs courier + AWB (`COURIER_PATTERN`, `TRACKING_PATTERN`), and writes history + `logAudit` in the same
  transaction. PAID and REFUNDED are never set by hand.
- Cancel: PENDING → `releasePendingOrder(…, 'ADMIN')`; PAID/PROCESSING → CANCELLED, stock back as RETURN movements,
  `RefundRequest` for the refundable amount. RETURNED can restock (RETURN movements) when ticked.
- Refunds: `src/server/payments/admin-refund.ts`, `refunds.issue` (ADMIN only). Refundable = captured − PENDING/PROCESSED
  refunds, checked under order + payment row locks (`checkRefundAmount`); one refund ≤ one payment's remainder;
  `Refund.idempotencyKey` (one per form). Processed refunds update payment/order through `applyRefundStatus`.
- Invoices: `src/server/invoices/` (`data.ts` builds from order snapshots + `Invoice.seller` snapshot, `pdf.ts` with
  pdf-lib, "Rs." because the built-in font has no ₹, `words.ts` Indian amount in words). Routes:
  `/api/orders/<n>/invoice` (owner or guest token via `findOrderForViewer`, else 404) and
  `/api/admin/orders/<n>/invoice` (`orders.manage`). Packing slip: `/admin/orders/<n>/packing-slip`.
- HSN: `Product.hsnCode` (required to publish), copied to `OrderItem.hsnCode` at checkout.
  `gst.shippingTaxable` (default off) taxes shipping at the highest item rate; the invoice derives shipping GST as
  order tax − item tax.
- CSV output: `toCsv`/`csvCell` in `src/lib/csv.ts` (formula-safe). `Order.placedAt` is written by checkout (app time).

## Inventory, dashboard and reports

- **What counts as a sale** (one definition, `src/server/reports/definition.ts`; use it everywhere):
  sale = order with `paidAt` (grand total incl. GST + shipping), dated by `paidAt`; refund = Refund `PROCESSED`, dated by
  `Refund.processedAt`; **net sales = sales − refunds**; AOV = net ÷ sale orders. Product/category reports leave out
  CANCELLED/REFUNDED orders and show reconciliation rows (charges, reversed orders, refunds) that add up to net sales.
- **Days are India days.** `src/lib/ist.ts` (`istYmd`, `dayRange`, `parseDayRange`). In SQL compare UTC timestamps with
  `utc(date)` and group with `istDay('o."paidAt"')`; never rely on the database's own timezone.
- Queries: `src/server/reports/reports.ts` (sales by day/product/category, GST summary, refunds, stock valuation),
  `dashboard.ts`, `csv.ts` (every report as CSV rows; the page renders the same rows). Reports and money on the dashboard
  need `reports.view` (ADMIN only); export route `/api/admin/reports/<report>/export`.
- Inventory: `src/server/inventory/inventory.ts` (list, `adjustStock` with reasons RESTOCK/DAMAGED/CORRECTION/TRANSFER,
  `setCostPrice`, history) and `bulk.ts` (CSV preview + apply; rules in `src/lib/inventory/csv-rules.ts`). Removing stock
  never goes below `reservedStock`; apply re-checks every row under `FOR UPDATE` locks (id order) and saves all or none.
  Every change: increment + `StockMovement` (with `note`) + `logAudit` in one transaction, then `revalidateCatalog()`.
- `ProductVariant.costPrice` (optional, paise) is for stock valuation only; never show it on the storefront.
- Setting `inventory.lowStockThreshold` (Settings page, default 5): low = 1..threshold available, out = 0.

## Coupons

- Maths (pure, `src/lib/coupons/math.ts`): eligible lines = coupon categories (+ subcategories via `withSubcategories`) or
  products, all lines if none; `excludeDiscounted` drops lines below MRP. PERCENT = floor(eligible × bps / 10000), capped at
  `maxDiscount`; FLAT = min(value, eligible). **Allocation: largest remainder** (`allocate`): floor shares, leftover paise
  one each to the largest remainders (ties: bigger line, then variant id), so line discounts sum exactly to the discount.
- Pricing: `priceOrder` lines take `discount`; GST is on `lineTotal − discount`, slab chosen with `netUnitPrice` (per piece
  after discount, rounded UP). Minimum order = bag subtotal BEFORE discount; free shipping uses the amount AFTER discount;
  shipping is never discounted. The fingerprint includes the discount.
- Rules and messages: `checkCoupon` (`src/server/coupons/coupons.ts`), used by the bag (`Cart.couponId`, checked on every
  view, removed with `couponNotice` when it stops applying), the quote and create-order (stage `checkout`).
- Reservation = a PENDING, unexpired order with `Order.couponId`; used = redemptions + reservations (`usesSoFar`,
  `usesByCustomer` by account or email). create-order locks the coupon row (`lockCoupon`) last, after cart and variants.
  `CouponRedemption` is created only in `markOrderPaid` (`recordRedemption`); expired/cancelled orders free their use.
- `OrderItem.discountAmount` per line; a deferred DB trigger checks they sum to `Order.discountTotal`. Reports use
  `lineTotal − discountAmount`.
- Admin (`coupons.manage`, ADMIN): `src/server/coupons/admin.ts` (save with `updatedAt` conflict check, pause, delete if
  unused else archive), all audited. Codes are stored upper-case (CHECK), so they're unique ignoring case.

## Returns and exchanges

- Rules (pure, `src/lib/returns/rules.ts`): window = until the end of the Nth India day after `deliveredAt`
  (setting `returns.windowDays`, default 7); final sale = `Product.nonReturnable` or the category or any parent
  `nonReturnable`; `returnValue(line, already, qty)` = value(first already+qty) − value(first already), so partial
  returns add up exactly to what was paid (after coupon, GST included) and each value = taxable + GST parts.
- Customer (`src/server/returns/returns.ts`, page `/order/<n>/return`, owner or guest token): `createReturnRequest`
  locks the order row; units in non-rejected requests can't be asked for again; exchange = another size, same colour,
  with free stock. Order DELIVERED/RETURNED → RETURN_REQUESTED. Photos: signed Cloudinary upload to
  `modern-closet/returns/<orderId>/`, re-checked (signature, folder, format, ≤5 MB), max 3.
- Admin (`src/server/returns/admin.ts`, `returns.manage`; refunds `refunds.issue`): REQUESTED → APPROVED (exchange
  size reserved, RESERVE) / REJECTED (reservation released) → RECEIVED (every unit RETURN into stock; write-off then
  DAMAGED out) → REFUNDED (`issueRefund` with `returnRequestId`, amount = items' value + shipping only if
  `returns.refundShipping` and everything came back) or EXCHANGED (zero-value `Order.kind = EXCHANGE` in PROCESSING,
  reserved → SALE) → CLOSED. `settleOrderStatus` moves the order to RETURNED (or back to DELIVERED if all rejected).
  Return statuses are never set on the order page by hand. Each step: AuditLog, emails via the outbox.
- Exchange orders have no payment, no invoice and don't count as sales (`paidAt` null). CHECK keeps them zero-value
  and linked. Credit notes are NOT generated yet: per-item taxable/GST parts are stored on `ReturnItem` for later
  (confirm the treatment with the CA first).

## Reviews, wishlist, homepage content, Coming soon

- Reviews (`src/server/reviews/reviews.ts`, rules `src/lib/reviews/rules.ts`): only the buyer of a DELIVERED
  `kind = ORDER` order line, one per (user, product). Every submit/edit → PENDING. Only APPROVED reviews show or count.
  `Product.ratingCount`/`ratingSum` are recomputed with `refreshRating(tx, productId)` in the same transaction as any
  status change. Moderation (`reviews.manage`) via `moderateReview` (row lock, hide needs a reason, audited).
  Review JSON-LD only when `ratingCount > 0`, from real approved reviews.
- Wishlist (`src/server/wishlist/`): APIs `/api/wishlist`, `/api/wishlist/[productId]`, `/api/wishlist/merge` via
  `wishlistRoute` (same-origin, rate limits, strict Zod). Visible products only, max 100. Guests: localStorage
  `mc_wishlist` (`src/lib/wishlist/store.ts`), merged after login.
- Homepage content (`src/server/content/content.ts`, `content.manage`, ADMIN): `Announcement`, `HeroBanner`,
  `FeaturedCollection` with optional schedules (`isLive`/`liveItems` in `src/lib/content/schedule.ts`). Links must pass
  `isSafeLink` (site path or https; also a DB CHECK). Read through `getHomeContent` (cache tag `content`); with nothing
  live the home page uses our own products and built-in wording. The hero banner supplies the hero text; featured
  collections with a photo become the editorial blocks (`usePuffer` tiles are skipped: the puffer hero was removed).
- Coming soon: `Product.showBeforeLaunch` + future `launchAt` → listed with badge/countdown, no buy buttons, no offers
  in JSON-LD. Cart/checkout still refuse it (they use launched-only visibility). Launch notices reuse
  `BackInStockRequest`; `queueBackInStock` waits for `launchAt`.

## Content pages, contact, stores, SEO

- Pages in `src/app/(shop)/` (about, contact, faq, stores, privacy, terms, shipping-policy, returns-policy,
  cancellation-policy); the list lives in `src/lib/content/pages.ts` (footer, sitemap, policy menu). Policies quote
  `policyFacts()` (`src/server/content/policies.ts`, from Settings), never hard-coded numbers; unknowns use `<Todo>`.
  When behaviour changes (returns, shipping, cancellation), update the policy text too. Bump `POLICIES_UPDATED`.
- Contact + newsletter: `src/server/content/contact.ts`, rules in `src/lib/contact/rules.ts`, actions in
  `src/app/actions/public.ts`. Strict Zod, rate limits (`LIMITS.contact*`, `newsletterIp`), honeypot field
  `website` (silently accepted, nothing stored). Never auto-email the sender. IPs stored only as `hashIp()`.
  Inbox `messages.manage` (STAFF too); newsletter list/export `customers.export`; stores `content.manage`.
- Stores: `src/server/content/stores.ts` (cache tag `stores`); map links https only (also a CHECK), never embedded.
- SEO rules in `src/lib/seo.ts`: indexing only with `ALLOW_INDEXING=true` (never on Vercel previews);
  `robotsRules`, `listingRobots` (filtered/sorted/paged listings noindex,follow). Sitemap `src/server/seo/sitemap.ts`
  uses `visibleProductWhere`. Every page sets `alternates.canonical`; private pages set noindex.
- JSON-LD only through `<JsonLd>` (`src/components/seo/JsonLd.tsx`, escapes `<`); never hand-roll
  `dangerouslySetInnerHTML` for structured data. Organization/WebSite: `src/server/seo/site-jsonld.ts`.
- Error pages: `src/app/not-found.tsx`, `error.tsx`, `global-error.tsx`, `(shop)/not-found.tsx`, `(shop)/error.tsx`
  (no error details shown; digest only). Icons: `src/app/icon.svg`, `apple-icon.tsx`, `opengraph-image.tsx` (next/og).

## Email

- **Never send email directly.** Queue it with `queueEmail(tx, { event, template, to, props })`
  (`src/server/email/outbox.ts`) inside the same transaction as the event, then call `kickEmails()` after the
  transaction (sends in the background via `after()`; inline outside a request). Order/payment/stock helpers live in
  `src/server/payments/emails.ts`; admin alerts via `queueAdminAlert` (setting `email.alertRecipients`, else ADMINs).
- `EmailLog` is outbox + log: unique `(eventKey, recipient)` (event keys like `order.confirmed:<n>`, `refund:<id>`), so a
  repeated event never sends twice. Job `send-emails` (every minute) claims rows with `FOR UPDATE SKIP LOCKED` +
  `lockedUntil`, retries with `BACKOFF_MINUTES` and marks FAILED after `MAX_ATTEMPTS` (422 = permanent). The row id is
  the provider's idempotency key.
- Templates: `src/server/email/templates/` (React Email; plain text generated from the HTML). Each has a subject, sample
  data (preview at `/api/admin/emails/preview/<name>`, dev only) and `secret` for one-time links (props encrypted with
  `AUTH_SECRET`, wiped after sending). Build order emails only from order snapshots (`orderEmailProps`).
- Provider: `EMAIL_PROVIDER=resend` + `RESEND_API_KEY` + `EMAIL_FROM` (`src/server/email/resend.ts`, plain fetch), else
  console. Tests swap it with `setEmailService`. Transactional mail only; no marketing emails.

## Customer account

- Pages under `src/app/(shop)/account/` (overview, orders, order detail, addresses, profile); guest tracking at
  `/track`. Server logic in `src/server/account/` (orders, cancel, addresses, profile, track).
- **Ownership:** every account query/write includes the logged-in `userId` in its `where` (orders by
  `orderNumber + userId`, addresses by `id + userId`). Another customer's id is "not found", never "forbidden".
  Actions in `account/actions.ts` start with `requireUser()` and pass only `user.id`.
- Cancel (`cancelMyOrder`, `src/lib/orders/cancel-rules.ts`): PENDING → release reservation; PAID (not yet
  PROCESSING) → CANCELLED, RETURN movements, `RefundRequest` (REQUESTED) for admin approval. Order row locked.
- `Order.cancelReason`: EXPIRED | CUSTOMER | REPLACED | ADMIN. Only EXPIRED orders may be revived by a late
  payment; others are refunded automatically (`mark-paid.ts`).
- Address book uses the same rules as checkout (`addressSchema` + `checkDeliverable` in
  `src/server/shipping/deliverable.ts`), max 10, one default.
- Password change logs out every session (including the current one). Account deletion anonymises the user
  (`deletedAt`, email `deleted-<id>@deleted.invalid`), deletes addresses/cart/wishlist/tokens/Google link,
  keeps orders and invoices; refused while an order is active.
- Guest tracking (`trackOrder`): order number + email or phone, rate-limited per IP and per order, returns
  status and timeline only; wrong details and unknown orders give the identical message.
- Forms that can fail validation return the typed `values` and re-render with them (React resets forms after
  an action).

## Auth

- Auth.js v5 (`src/auth.ts`): email + password, and Google when `AUTH_GOOGLE_ID/SECRET` are set.
  JWT session cookie holds only `uid`, `role`, `sv` (sessionVersion).
- **Always guard on the server** with `src/server/auth/session.ts`:
  `getCurrentUser()`, `requireUser()`, `requireRole(['STAFF','ADMIN'])`, `requireVerifiedUser()`.
  They re-read the user from the DB (blocked, role and sessionVersion checked every request).
  Route handlers: wrap in `withApiAuth(...)` for JSON 401/403. Pages: pass `{ redirect: true }`.
- `src/proxy.ts` (Next 16 middleware) only checks that someone is logged in for `/account`, `/admin`,
  `/api/admin`. It never checks roles (the cookie role can be stale); pages and APIs do, from the DB.
- Placing an order: guests may check out (email + phone, no account). Logged-in users must have a verified
  email; blocked accounts are refused (also as a guest with their email). Browsing and logging in need nothing.
- Password change/reset bumps `User.sessionVersion`, which logs out every session.
- Auth logic lives in `src/server/auth/service.ts` (framework-free, tested); server actions in
  `src/app/(auth)/actions.ts` only parse forms and call it.
- Never reveal whether an email has an account (signup, login and forgot-password use generic replies).
- Auth emails (verify, reset, existing-account notice, welcome after verification) go through the email outbox (see Email).

## Security (see SECURITY.md)

- Headers and CSP: `src/lib/security-headers.ts` (applied in `next.config.ts`). A new outside service needs its
  origin added there (and in the test), or the browser blocks it.
- `tests/unit/security.test.ts` scans the code: admin pages/actions/routes must guard first, state-changing public
  routes must check the origin, only `NEXT_PUBLIC_RAZORPAY_KEY_ID` may be public, `dangerouslySetInnerHTML` only
  in `JsonLd`, no string-built SQL. Keep it passing; don't add exemptions without review.
- `clientIp()` never uses the first `x-forwarded-for` entry. Production email never prints messages to the log.
- Dependencies: `effect` is pinned via `overrides` (Prisma CLI advisory). Tell the user before major upgrades.

## Performance and accessibility

- Measure with `npm run perf:audit` against a production build (port 3100); never judge speed in `next dev`.
- Storefront pages use `Nav.tsx` and `Footer.tsx` (server components; only the menus, search and bag are client
  code). Browser components must not import Zod modules: put shared constants in small files
  (`lib/contact/constants.ts`, `lib/reviews/fit.ts`, `lib/catalog/size-units.ts`).
- Images: `next/image` (or `ProductImage`) with `sizes`; only the first visible image gets `priority`.
- Below-the-fold home blocks use `content-visibility: auto`. No `Cross-Origin-Opener-Policy` header (breaks
  Lighthouse/PageSpeed). Every animation uses transform/opacity only.
- Slide-out panels use `useModalPanel` (`src/lib/a11y/`): inert when closed, Tab trapped, Escape, focus return.
- Touch targets ≥ 44 px under `@media (pointer: coarse)`; errors linked with `aria-describedby`; sold-out options use
  `aria-disabled` (still focusable), not `disabled`.
- `/cart` and `/checkout` render the bag on the server with `peekCart` (read-only; no merge, no cookie changes).

## Deployment (see DEPLOY.md, RUNBOOK.md, GO-LIVE-CHECKLIST.md)

- Environments: local / staging / production (`APP_ENV`), separate Vercel projects and Neon projects (Singapore;
  functions `sin1` in vercel.json). `src/lib/env.ts` + `src/instrumentation.ts`: a deployed server refuses to start
  with missing/unsafe variables. Add new required variables there, in `.env.example` and in DEPLOY.md §4.
- Staging password: `src/lib/staging-gate.ts` via `src/proxy.ts` (exempt: webhooks, cron, `/api/health`).
- Uploads go under `cloudinaryFolder()` (`CLOUDINARY_FOLDER`), never a hard-coded folder.
- Sentry is server-only (`src/lib/sentry.ts` scrubs personal data). Don't add the browser SDK without measuring.
- Migrations/seed/admin on staging or production only through `npm run env -- <staging|production> …`.
  Migrations must be additive (expand, then contract in a later release) so Instant Rollback stays safe.

## How we work

- **One feature at a time.** Finish, test and get approval before starting the next.
- **Tests are required** for cart, checkout and payment logic: price recalculation,
  stock checks, order status transitions, payment verification and webhook handling.
- Don't change the design system (tokens, header, home layout) unless asked; new UI follows
  `design-reference/README.md`.
