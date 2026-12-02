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
| `npm run orders:expire` | Cancel unpaid orders past their payment window and release their stock (every 15 min on Vercel) |
| `npm run carts:cleanup` | Delete guest carts untouched for 30 days (runs daily on Vercel via `vercel.json`) |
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
| `/order/<number>` | The order (owner, or a guest with the secret link). Until payments exist, a dev-only "Mark as paid" button |

- Shoppers only ever see products that are **Published**, whose launch date has passed, and whose category (and its parents) is active.
- Filters and sort live in the URL (`/shop/tees?size=M&color=navy&max=1500&sort=price_asc`), so links can be shared.
- Lists are cached; saving anything in the admin refreshes them at once, and scheduled launches appear within a minute.
- Drafts, archived and not-yet-launched products are a 404 for shoppers. Staff with product access can open them to preview.
- The pincode box checks **Admin › Pincodes**; the delivery estimate uses the `shipping.deliveryDaysMin` / `shipping.deliveryDaysMax` settings (3–7 days by default).
- Checkout needs **Admin › Settings › Business state** (for CGST/SGST vs IGST) and at least one pincode in
  **Admin › Pincodes**. Unpaid orders hold stock for `orders.expiryMinutes` (default 30).
- Cart: at most `cart.maxQtyPerItem` (default 5) of one item. Guest carts are kept 30 days. In production set
  `CRON_SECRET` (a long random string) so the daily cleanup job can run.
- Set `APP_URL` in `.env` to the real site address in production: canonical links and breadcrumbs use it.

