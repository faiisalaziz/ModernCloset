// Job: housekeeping (daily). Only deletes data that has no further use; orders, payments,
// refunds and invoices are never touched.

import { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { deleteStaleGuestCarts } from '@/server/cart/cleanup';
import { deleteOldMessages } from '@/server/content/contact';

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
  // Email log: keep a year of sent mail; failed emails lose their data (personal details) after 30 days.
  const emailsDeleted = (await db.emailLog.deleteMany({ where: { status: 'SENT', sentAt: { lt: new Date(now.getTime() - 365 * DAY) } } })).count;
  const emailsCleared = (
    await db.emailLog.updateMany({
      where: { status: 'FAILED', failedAt: { lt: new Date(now.getTime() - 30 * DAY) }, OR: [{ props: { not: Prisma.DbNull } }, { propsEncrypted: { not: null } }] },
      data: { props: Prisma.DbNull, propsEncrypted: null },
    })
  ).count;
  // Contact messages: handled ones are kept 180 days.
  const contactMessages = await deleteOldMessages(now);
  return { guestCarts, authTokens, webhookEvents, rateLimits, jobRuns, emailsDeleted, emailsCleared, contactMessages };
}
