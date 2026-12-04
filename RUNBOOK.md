# Runbook: what to do when something goes wrong

Start at the symptom. Each section says where to look, what to check, safe fixes, and when to call for
help. Admin pages mentioned are in the shop's admin (`/admin`).

**Golden rules**
- **Never mark an order paid by hand** (the app doesn't allow it, on purpose).
- **Never edit stock numbers directly in the database.** Use Admin › Inventory, which records every change.
- **Never change data in production to "test" something.** Use staging.
- **Write down** what you saw and did (time, order numbers). It helps if you need Razorpay or Neon support.

Where things are:

| What | Where |
| --- | --- |
| Errors | Sentry (production environment), Vercel → Logs (last day) |
| Payments needing a decision | Admin › Payment issues |
| Background jobs | Admin › Jobs (runs, failures, "Run now") |
| Emails | Admin › Emails (failed ones can be retried) |
| Who changed what | Admin › Audit log |
| Is the site up? | `https://<domain>/api/health`, your uptime monitor |
| Razorpay's view | dashboard.razorpay.com → Transactions, Webhooks |

---

## 1. "Payments are failing" / "I paid but the order says unpaid"

**Check first**
1. **Razorpay → Transactions → Payments:** find the payment by amount, time or the customer's email or phone.
   - **Captured:** the money arrived. Go to step 2.
   - **Failed:** the bank or UPI app refused it. The customer can retry from their order page, and the
     order stays reserved until it expires (`orders.expiryMinutes`). Nothing for you to do.
   - **Authorized but not captured:** see "Stuck authorizations" below.
2. **Admin › Orders:** open the order. A captured payment should show the order as PAID within a minute.
   If not:
   - Admin › **Payment issues**: anything odd (wrong amount, unknown order, payment after expiry) is
     flagged here instead of being marked paid. Read the message and follow it.
   - Admin › Jobs → **reconcile → Run now**. It asks Razorpay about recent unpaid orders and marks paid
     the ones Razorpay confirms.
3. **Sentry:** look for errors in `payments`, `webhook` or `checkout`.

**Many payments failing at once**
- Razorpay → Settings → **API Keys**: were the keys regenerated? If so, the old ones in Vercel no longer
  work. Update `RAZORPAY_KEY_ID`, `NEXT_PUBLIC_RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in Vercel →
  Redeploy.
- **Check Razorpay's status page** (status.razorpay.com). If they're down, wait; checkout shows the error
  to shoppers and nothing is charged.
- **Live mode:** if Razorpay suspended the account or KYC lapsed, the Razorpay dashboard says so.
  Contact Razorpay support.

**Stuck authorizations:** Razorpay normally captures automatically (auto-capture is on by default). If a
payment stays "authorized", check Razorpay → Settings → Payment capture, and contact Razorpay support.
Don't capture by hand unless the order shows as PAID in Admin.

**Paid twice / paid after the order expired:**
- The app handles this itself. If the items are still free, the order is revived. Otherwise it refunds
  automatically and emails the customer.
- You'll see it in Admin › Payment issues. Check the refund appears in Razorpay → Refunds.

## 2. "The webhook stopped" (orders stay unpaid until the reconcile job runs)

**Signs:**
- Razorpay → Webhooks shows failed deliveries, or emails you about them.
- Orders become PAID only every 30 minutes (when reconcile runs) instead of within seconds.

**Check**
1. Razorpay → Account & Settings → **Webhooks** → your webhook → recent deliveries. Read the response code:
   - **400:** wrong secret. `RAZORPAY_WEBHOOK_SECRET` in Vercel must match the secret in the Razorpay
     webhook exactly. Fix it (or set a new secret in both places) → Redeploy.
   - **401 or an HTML page:** on staging, the password page? The webhook path is exempt, so check the URL
     is exactly `/api/webhooks/razorpay`.
   - **404:** wrong URL (staging vs production, `www` vs not). Use the main domain.
   - **500:** the app failed. Look in Sentry and Vercel → Logs. Razorpay retries automatically for a while.
   - **Timeout / no response:** is the site up? See section 5.
2. Check the webhook is **active** and the events are ticked: `payment.captured`, `payment.failed`,
   `order.paid`, `refund.processed`, `refund.failed`.
3. **Make sure you're looking at the right mode.** In Live mode, look at the **Live** webhooks (the Test
   ones are separate).

**After fixing:**
1. In Razorpay, resend the failed deliveries. Safe: the app ignores events it has already processed.
2. Run Admin › Jobs → reconcile.
3. Check Admin › Payment issues.

## 3. "Stock looks wrong"

**Understand the numbers first:**
- **Stock** is what you physically hold for the website.
- **Reserved** is held by unpaid orders (released when they expire, about 30 minutes later) and by
  approved exchanges.
- **Available** = stock − reserved. The shop only sells what's available.

**Check**
1. Admin › Inventory → the variant → **History**. Every change is listed with its reason:
   - sale
   - order cancelled (return to stock)
   - return received
   - manual adjustment, with who made it and their note
2. Admin › Audit log for manual adjustments and CSV imports.
3. **Reserved looks stuck?** Check the Admin › Jobs → **expire-orders** runs. If it isn't running, see
   section 6. Then "Run now". Expired unpaid orders release their reservations.
4. **After a database restore:** sales made after the restore point are gone from the database but the
   goods may have shipped. Compare with Razorpay and your shipping records.

**Fix**
- Count the real stock, then Admin › Inventory → **Adjust**:
  - Use the reason **Correction** and a clear note ("physical count 12 Dec").
  - Adjustments add or remove an amount; they never overwrite.
  - You can't go below what's reserved.
- For many variants, use Admin › Inventory → **CSV import**: preview, then apply. It's all or nothing.
- Never change `stock` or `reservedStock` directly in the database.

## 4. "Emails aren't arriving"

1. Admin › **Emails**:
   - **Queued:** waiting for the send-emails job. Check Admin › Jobs; it runs every minute.
   - **Failed** with "No email provider configured": set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` and
     `EMAIL_FROM` in Vercel → Redeploy → **Retry** the failed emails.
   - **Failed** with a Resend error: read it. A domain not verified means checking the DNS records
     (DEPLOY.md step 8); a bad key means a new key in Vercel.
   - **Sent** but the customer didn't get it: ask them to check spam. In Resend → Emails, see whether it
     was delivered or bounced.
2. **Many in spam:** check SPF, DKIM and DMARC with a checker (for example mail-tester.com) and in
   Resend → Domains.

## 5. "The site is down" (or very slow)

1. **Open `https://<domain>/api/health`:**
   - `{"ok":true}`: the app and database are fine. The problem may be one page (check Sentry) or the
     shopper's network.
   - `{"ok":false}` (503): the app runs but **can't reach the database**. Go to step 3.
   - **Nothing / a Vercel error page:** the app isn't running. Go to step 2.
2. **Vercel → Deployments:**
   - **The latest deployment failed or crashes at start?** Open its logs. If it says
     "Modern Closet cannot start: fix these environment variables", fix the listed variables → Redeploy.
   - **It started after a new release?** **Instant Rollback** to the previous deployment (DEPLOY.md
     step 12), then investigate.
   - **Check vercel-status.com** for a Vercel outage.
3. **Database:**
   - **Neon console:** is the project active? Check neonstatus.com.
   - **Compute suspended for billing?** Fix billing.
   - **Hit a limit** (storage, connections)? Raise it.
   - **The app uses the pooled URL** (`-pooler`). If `DATABASE_URL` was changed to the direct one, too
     many connections can fail. Put back the pooled URL → Redeploy.
4. **Slow but up:**
   - **Neon → Monitoring:** CPU at the maximum compute size? Raise the autoscaling maximum.
   - **Vercel → Observability:** which route is slow?
   - **A big CSV import or report running?** Wait for it.
5. **Domain problems:**
   - Vercel → Domains shows "Invalid configuration": the DNS records changed at the registrar.
   - An expired domain stops everything. Turn on auto-renew.

## 6. "A background job isn't running"

1. Admin › **Jobs**: last run time and result for each job. A failed run shows its error.
2. Vercel → project → **Settings → Cron Jobs**:
   - Are they listed and enabled? ("Disable Cron Jobs" must be off for production.)
   - They only run for the **production** deployment, on the Pro plan.
3. Runs refused with 401 mean `CRON_SECRET` in Vercel doesn't match. Vercel sends the project's own
   secret automatically; check you didn't set a different one by mistake → Redeploy.
4. **To catch up:** Admin › Jobs → **Run now** (safe; jobs never run twice at the same time).

## 7. Someone may have got into an account / a key leaked

1. **Leaked key:**
   1. Rotate it at once at the provider: Razorpay → regenerate keys; Resend, Cloudinary or Neon → new
      key or password.
   2. Update the variable in Vercel → Redeploy.
   3. For `AUTH_SECRET`, rotating logs everyone out.
2. **Admin account compromised:**
   1. Block the account. There's no admin button for this yet, so use Prisma Studio:
      ```
      npm run env -- production npx prisma studio
      ```
      Open `User`, find the account and set **isBlocked** to true. That logs it out everywhere at once,
      because every request re-checks it.
   2. Check the Audit log for what it changed.
   3. Have the owner reset their password (forgot-password). Then set isBlocked back to false, and review
      the other staff accounts.
3. Note the time and what you did. If customer data may have been exposed, ask a lawyer about your
   duties under India's data protection law (DPDP Act).

## 8. Restore or roll back

See DEPLOY.md **step 11** (restore) and **step 12** (rollback, failed migrations).
