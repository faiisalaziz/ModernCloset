// Job: send emails (every minute). Queues back-in-stock emails whose items are available again,
// then sends whatever is due from the outbox (new emails and retries). Safe to overlap: rows are
// claimed with FOR UPDATE SKIP LOCKED, and each email has its own idempotency key at the provider.

import { sendDueEmails } from '@/server/email/outbox';
import { queueBackInStock } from '@/server/payments/emails';

export async function sendEmailsJob(now = new Date()) {
  const backInStock = await queueBackInStock();
  const total = { backInStock, sent: 0, retried: 0, failed: 0 };
  // Up to 200 per run; anything beyond waits for the next minute.
  for (let i = 0; i < 4; i++) {
    const c = await sendDueEmails({ limit: 50, now });
    total.sent += c.sent;
    total.retried += c.retried;
    total.failed += c.failed;
    if (c.sent + c.retried + c.failed < 50) break;
  }
  return total;
}
