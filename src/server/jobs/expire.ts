// Job: expire unpaid orders (every 5 minutes).
// For each PENDING order past expiresAt: ask Razorpay whether a payment actually went through
// (then markOrderPaid instead); otherwise cancel it and release the held stock, exactly once.

import { db } from '@/lib/db';
import { confirmPayment, paymentRowInclude } from '@/server/payments/confirm';
import { gateway, paymentsConfigured, type RzpPayment } from '@/server/payments/razorpay';
import { EXPIRED_NOTE, releasePendingOrder } from '@/server/orders/release';

/** If Razorpay can't be reached, wait this long past expiry before releasing anyway (late payments are still handled). */
const MAX_DEFER_MS = 60 * 60_000;

export async function expireUnpaidOrders(now = new Date(), limit = 200) {
  const counts = { due: 0, paid: 0, expired: 0, skipped: 0, deferred: 0 };
  const due = await db.order.findMany({
    where: { status: 'PENDING', expiresAt: { lte: now } },
    orderBy: { expiresAt: 'asc' },
    take: limit,
    select: { id: true, expiresAt: true, payments: { where: { razorpayOrderId: { not: null } }, select: { razorpayOrderId: true } } },
  });
  counts.due = due.length;

  for (const o of due) {
    // 1. Did the customer actually pay? (A payment can succeed without our verify call or webhook arriving.)
    if (o.payments.length && paymentsConfigured()) {
      let success: { payment: RzpPayment; razorpayOrderId: string } | null = null;
      let unreachable = false;
      for (const p of o.payments) {
        try {
          const list = await gateway().fetchOrderPayments(p.razorpayOrderId!);
          const hit = list.find((x) => x.status === 'captured' || x.status === 'authorized');
          if (hit) {
            success = { payment: hit, razorpayOrderId: p.razorpayOrderId! };
            break;
          }
        } catch {
          unreachable = true;
        }
      }
      if (success) {
        const row = await db.payment.findUnique({ where: { razorpayOrderId: success.razorpayOrderId }, include: paymentRowInclude });
        if (row) {
          const r = await confirmPayment(row, success.payment);
          if (r.result === 'paid' || r.result === 'alreadyPaid' || r.result === 'latePaid') {
            counts.paid++;
            continue;
          }
          // A mismatch is in Admin › Payment issues; the order still expires so its stock isn't held forever.
        }
      } else if (unreachable && now.getTime() - (o.expiresAt?.getTime() ?? 0) < MAX_DEFER_MS) {
        counts.deferred++; // try again next run rather than release without asking
        continue;
      }
    }

    // 2. Expire it. SKIP LOCKED: if another run (or a payment) holds the row, leave it to them.
    const released = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Order" WHERE "id" = ${o.id} AND "status" = 'PENDING' AND "expiresAt" <= ${now}
        FOR UPDATE SKIP LOCKED`;
      if (rows.length === 0) return false;
      return releasePendingOrder(tx, o.id, EXPIRED_NOTE, 'EXPIRED');
    });
    if (released) counts.expired++;
    else counts.skipped++;
  }
  return counts;
}
