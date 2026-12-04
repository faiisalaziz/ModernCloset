# Security

How Modern Closet protects customers, money and data, what the December 2026 audit found, and what
to do before going live.

## Reporting a problem

If you find a security issue, email **security@&lt;your-domain&gt;** _(TODO: set up this address)_ with
steps to reproduce. Please don't test against real customers' data or run automated scanners against the
live shop. We aim to reply within 2 working days.

## How the shop is protected

| Area | Protection | Where |
| --- | --- | --- |
| Passwords | Argon2id (19 MiB, 2 passes); dummy hash for unknown emails so timing reveals nothing | `src/server/auth/passwords.ts` |
| Login and sign-up | Rate limits per IP and per email; same message whether or not an account exists; blocked users told only after a correct password | `src/server/auth/service.ts`, `rate-limit.ts` |
| Sessions | httpOnly, `SameSite=Lax`, `Secure` cookie (`__Secure-` in production); every request re-reads the user (blocked, deleted, role, `sessionVersion`), so a password change or block logs out everywhere | `src/server/auth/session.ts` |
| Reset and verify links | Random tokens, stored as SHA-256, single use, expire (1 h / 24 h) | `src/server/auth/tokens.ts` |
| Redirect after login | Same-site paths only; backslashes, control characters and `//` refused | `safeCallbackUrl` |
| Admin access | `requirePermission()` on every admin page, API and server action, read from the database (a role in the cookie is never trusted). **A test scans the code** and fails if one is missing. | `src/lib/permissions.ts`, `tests/unit/security.test.ts` |
| Other customers' data | Every account query includes the logged-in user's id; guest order links use an HMAC token (only its hash stored, compared in constant time); someone else's order is "not found" | `src/server/account/*`, `src/server/orders/access.ts` |
| Prices | The browser sends only ids and quantities; strict Zod bodies refuse any `price`/`total` field; the server re-prices every time and checks a quote fingerprint | `src/server/checkout/*`, `src/server/cart/*` |
| Payments | Razorpay test mode enforced (`rzp_live_` refused); checkout signature over **our** stored Razorpay order id, timing-safe; payment re-fetched from Razorpay; amount and currency checked; webhooks verified on the raw body, size-capped, idempotent per event id; refunds limited under row locks | `src/server/payments/*` |
| Concurrency | Stock, coupons, refunds, payments and returns change under row locks in one transaction; tests fire parallel requests (last unit, coupon limit, double refund, same webhook three times at once, double click on pay) | `tests/db/*` |
| Input | Zod on every route and server action (strict: unknown fields refused); SQL through Prisma or tagged templates (values always parameters, a test forbids string-built SQL); CSV exports formula-safe | `src/lib/**/validation.ts`, `src/lib/csv.ts` |
| HTML | React escapes everything; Markdown rendered without raw HTML; JSON-LD only through one escaping component (a test enforces it) | `src/components/seo/JsonLd.tsx` |
| CSRF | Server actions: Next.js checks Origin. JSON APIs: same-origin check plus JSON-only bodies. Auth.js has its own CSRF token. A test checks every state-changing API route. | `src/server/cart/http.ts` |
| Uploads | Signed Cloudinary uploads (folder + formats fixed by our signature); before saving, the server re-checks Cloudinary's signature, the folder, format and ≤ 5 MB with Cloudinary's API, and deletes anything that fails | `src/server/catalog/images.ts`, `src/server/returns/returns.ts` |
| Rate limits | Postgres-backed (works across servers): login, sign-up, reset, cart, checkout, payment, tracking, pincode, contact, newsletter, search suggestions, recently viewed. The client IP comes from headers the platform sets, never the visitor-controlled first `x-forwarded-for` entry. | `src/server/auth/rate-limit.ts` |
| Headers | CSP (allowlist: self, Razorpay, Cloudinary, Google sign-in), `frame-ancestors 'none'` + `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS (production) | `src/lib/security-headers.ts` |
| Secrets | Only in `.env` (ignored by git, as are `.env.*`); only `NEXT_PUBLIC_RAZORPAY_KEY_ID` reaches the browser (a test enforces it); email props with one-time links encrypted at rest and wiped after sending; secret-looking fields redacted in the audit log and stored webhooks | `.gitignore`, `src/server/email/secret-props.ts`, `src/server/audit.ts` |
| Logging | No passwords, tokens, card or UPI data in logs; in production, emails are never printed to the log | `src/server/email/index.ts` |
| Audit | Every admin change (and data exports) in the audit log, in the same transaction as the change | `src/server/audit.ts` |
| Background jobs | `/api/cron/*` need `CRON_SECRET` (constant-time compare); jobs are idempotent and lock rows (`SKIP LOCKED`) | `src/server/jobs/*` |

### About the CSP

Scripts are allowed from our own site, Razorpay Checkout and inline. Inline scripts stay allowed because
Next.js puts its start-up code inline, and the alternative (a per-request nonce) would make every page
server-rendered on every visit. The protection against injected scripts comes from React escaping, strict
input validation and the JSON-LD rule. The CSP blocks scripts from any other site, plugins, `<base>`
hijacking, forms posting elsewhere, data being sent to unknown hosts, and framing (clickjacking).
**If you add a new outside service** (analytics, chat widget, another image host), add its origin in
`src/lib/security-headers.ts` and the test, or the browser will block it.

## Audit findings (December 2026)

Severity: **High** = money, accounts or other customers' data at risk; **Medium** = a realistic
weakness that needs other conditions; **Low** = hardening.

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| 1 | No security headers: no CSP; admin pages could be framed by another site (clickjacking) | Medium | **Fixed**: CSP and headers above; tests |
| 2 | Rate limits keyed on the **first** `x-forwarded-for` entry, which the visitor controls. On Vercel the platform overwrites the header, but behind any other proxy, IP limits (login, checkout…) could be dodged | Medium | **Fixed**: `x-vercel-forwarded-for` → `x-real-ip` → last proxy-added entry; tests |
| 3 | With no email provider in production, the fallback printed whole emails (password-reset and verification links) to the server log: anyone with log access could take over accounts | Medium | **Fixed**: production refuses to "send" and logs no content; the outbox retries and Admin › Emails shows the failure; test |
| 4 | `npm audit`: 3 "high" advisories, all `effect` (ReDoS) inside the Prisma **CLI**: a development tool, never reachable by visitors | Low (npm: high) | **Fixed**: override to `effect@^3.22.6` (same major); `npm audit` clean |
| 5 | `.gitignore` covered `.env` but not `.env.local` / `.env.production` | Low | **Fixed** |
| 6 | Login redirect accepted tabs/newlines (browsers strip them, so `/\t/evil.example` means `//evil.example`). Auth.js prefixes our own origin, so it wasn't exploitable | Low | **Fixed**: stricter check; tests |
| 7 | Webhook read the whole body before the size check | Low | **Fixed**: `Content-Length` checked first; test |
| 8 | Search suggestions and "recently viewed" APIs had no rate limit (trigram search is costly) | Low | **Fixed**: per-IP limits |
| 9 | Next.js 16.4.6 → 16.5.0 (minor) | Low | **Updated** |
| 10 | Cloudinary signed-upload parameters can't cap file size; a signature (valid 1 hour, only given to staff or the order's owner) could upload extra files to its folder | Low | **Accepted**: the server re-checks size/format/folder and deletes anything that fails; orphaned uploads are cleaned up when found |
| 11 | Same-origin check lets requests with no `Origin` and no `Sec-Fetch-Site` through (non-browser clients) | Low | **Accepted**: CSRF needs a browser, and browsers send one of them; JSON-only bodies also block form posts |
| 12 | Cross-Origin-Opener-Policy (added in the audit) stops Lighthouse/PageSpeed from measuring the site (Chrome swaps process mid-load: NO_NAVSTART) | Low | **Removed** in the performance work: external links use `noopener`, and Razorpay needs popups anyway |
| 13 | Git history | None found | Scanned all commits: only fake test keys (`rzp_test_…0001`) and placeholders |

Nothing High was found. Reviewed with no issues: password storage, reset/verify tokens, session
revocation, Google sign-in linking (verified emails only), admin guards (all pages, actions and routes),
ownership checks (orders, addresses, cart lines, wishlist, returns, invoices, guest links), price integrity,
Razorpay signatures and webhooks, refunds, SQL, Markdown/HTML output, CSV, uploads, cron auth, cookies and
dependencies.

## Before going live (checklist)

- [ ] **New secrets for production**, never reused from development: `AUTH_SECRET` (`npx auth secret`),
      `CRON_SECRET` (32+ random characters), database passwords, Razorpay, Cloudinary, Resend keys.
      If a secret ever lands in a chat, ticket or commit, **rotate it**.
- [ ] Razorpay: the code refuses live keys. Going live needs a deliberate code change in
      `razorpayConfig()` plus live keys and a live webhook (with its own secret) in the Razorpay dashboard.
- [ ] Email: `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` (verified domain with SPF/DKIM/DMARC).
- [ ] `APP_URL` = the real https address; `ALLOW_INDEXING=true` only on production.
- [ ] Vercel: production deploys only from `main`; preview deploys password-protected (Deployment Protection).
- [ ] Neon: production branch with backups/point-in-time restore; app uses the pooled URL, migrations the
      direct URL; nobody shares the production database URL.
- [ ] Admin accounts: unique strong passwords, one person per account, remove leavers (blocking logs them out at once).
- [ ] Set up the security contact address above.
- [ ] Turn on GitHub Dependabot / `npm audit` in CI; tell the team before any major upgrade.
- [ ] Review the legal pages with a lawyer (see README).

## Keeping it secure

- New admin page/action/route → `requirePermission` / `guardAction` first (the scan test will remind you).
- New public route that changes data → wrap it in `cartRoute` / `checkoutRoute` / `wishlistRoute` or call `sameOrigin`.
- New form or API → strict Zod schema on the server, even if the browser validates.
- Never `dangerouslySetInnerHTML` (use `<JsonLd>`), never `$queryRawUnsafe`.
- Money changes → one transaction, row locks, an idempotency key, and a test that runs it twice at once.
