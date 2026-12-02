// Job: reconcile payments with Razorpay (every 30 minutes).
// A) Razorpay shows a captured payment but our order is still unpaid → fix it (markOrderPaid, or the
//    late-payment refund). B) We have the order paid but Razorpay doesn't confirm the capture → report it.

import { db } from '@/lib/db';
import { confirmPayment, paymentRowInclude } from '@/server/payments/confirm';
import { flagPaymentIssue } from '@/server/payments/issues';
import { gateway, paymentsConfigured } from '@/server/payments/razorpay';

const LOOKBACK_MS = 7 * 24 * 60 * 60_000;
/** Payments confirmed in the last two minutes may still be settling at Razorpay; check them next time. */
const SETTLE_MS = 2 * 60_000;

export async function reconcilePayments(now = new Date(), limit = 100) {
  const counts = { checked: 0, fixed: 0, mismatches: 0, errors: 0 };
  if (!paymentsConfigured()) return { ...counts, notConfigured: 1 };
  const since = new Date(now.getTime() - LOOKBACK_MS);

  // A) Unpaid on our side (PENDING, or cancelled after expiry) with a Razorpay order from the last week.
  const unpaid = await db.payment.findMany({
    where: {
      razorpayOrderId: { not: null },
      status: { in: ['CREATED', 'FAILED', 'AUTHORIZED'] },
      order: { status: { in: ['PENDING', 'CANCELLED'] }, expiresAt: { gte: since } },
    },
    include: paymentRowInclude,
    take: limit,
  });
  for (const row of unpaid) {
    counts.checked++;
    try {
      const list = await gateway().fetchOrderPayments(row.razorpayOrderId!);
      const hit = list.find((x) => x.status === 'captured' || x.status === 'authorized');
      if (!hit) continue;
      const r = await confirmPayment(row, hit);
      if (r.result === 'paid' || r.result === 'latePaid' || r.result === 'refunding') counts.fixed++;
      if (r.result === 'mismatch') counts.mismatches++;
    } catch {
      counts.errors++;
    }
  }

  // B) Paid on our side: Razorpay must agree.
  const paid = await db.payment.findMany({
    where: { status: 'CAPTURED', razorpayPaymentId: { not: null }, capturedAt: { gte: since, lte: new Date(now.getTime() - SETTLE_MS) } },
    include: { order: { select: { status: true, orderNumber: true, grandTotal: true } } },
    take: limit,
  });
  for (const row of paid) {
    counts.checked++;
    try {
      const p = await gateway().fetchPayment(row.razorpayPaymentId!);
      const ok = (p.status === 'captured' || p.status === 'refunded') && p.amount === row.amount && p.order_id === row.razorpayOrderId;
      if (ok) continue;
      counts.mismatches++;
      await flagPaymentIssue(db, {
        kind: 'RECONCILE_MISMATCH',
        message: `Order ${row.order.orderNumber} is ${row.order.status.toLowerCase()} here, but Razorpay reports payment ${p.id} as ${p.status} for ${p.amount} paise. Check it in the Razorpay dashboard; nothing was changed automatically.`,
        orderId: row.orderId,
        paymentId: row.id,
        razorpayOrderId: row.razorpayOrderId,
        razorpayPaymentId: row.razorpayPaymentId,
        expectedAmount: row.amount,
        receivedAmount: p.amount,
      });
    } catch {
      counts.errors++;
    }
  }
  return counts;
}
