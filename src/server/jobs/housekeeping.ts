// Job: housekeeping (daily). Only deletes data that has no further use; orders, payments,
// refunds and invoices are never touched.

import { db } from '@/lib/db';
import { deleteStaleGuestCarts } from '@/server/cart/cleanup';

const DAY = 24 * 60 * 60_000;

export async function housekeeping(now = new Date()) {
  const guestCarts = await deleteStaleGuestCarts(now);
  const authTokens = (
    await db.authToken.deleteMany({
      where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { lt: new Date(now.getTime() - DAY) } }] },
    })
  ).count;
  const webhookEvents = (await db.webhookEvent.deleteMany({ where: { processedAt: { lt: new Date(now.getTime() - 90 * DAY) } } })).count;
  // Rate-limit windows are written with the database clock, so compare with it too.
  const rateLimits = await db.$executeRaw`DELETE FROM "RateLimit" WHERE "windowStart" < now() - interval '1 day'`;
  const jobRuns = (await db.jobRun.deleteMany({ where: { startedAt: { lt: new Date(now.getTime() - 90 * DAY) } } })).count;
  return { guestCarts, authTokens, webhookEvents, rateLimits, jobRuns };
}
