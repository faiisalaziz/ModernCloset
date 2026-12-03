// Automatic refunds (late payments we can't fulfil, double payments) and refund webhooks.

import type { PaymentIssueKind, RefundStatus } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { canTransition, type OrderStatus } from '@/lib/orders/status';
import { changeOrderStatus } from '@/server/orders/transitions';
import { flagPaymentIssue } from './issues';
import { gateway, GatewayError, type RzpRefund } from './razorpay';
import { kickEmails } from '@/server/email/outbox';
import { queueRefundEmail } from './emails';

export type RefundNotice = 'soldOut' | 'cancelled' | null;

/**
 * Refunds a captured payment in full, once. A Refund row is created first under a lock on the
 * Payment row, so the verify call and the webhook can never both start a refund.
 */
export async function refundPayment(paymentRowId: string, reason: string, opts: { kind: PaymentIssueKind; notify: RefundNotice }): Promise<'started' | 'exists' | 'failed'> {
  const start = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentRowId} FOR UPDATE`;
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentRowId }, include: { order: { select: { id: true, orderNumber: true, email: true, grandTotal: true, userId: true } } } });
    const existing = await tx.refund.findFirst({ where: { paymentId: p.id, status: { in: ['PENDING', 'PROCESSED'] } } });
    if (existing) return null;
    const refund = await tx.refund.create({ data: { paymentId: p.id, orderId: p.orderId, amount: p.amount, reason } });
    // Late payments: the customer hears at once why the money is coming back (sent once per refund).
    if (opts.notify) await queueRefundEmail(tx, refund.id, opts.notify);
    await flagPaymentIssue(tx, {
      kind: opts.kind,
      message: `${reason} A full refund of ${p.amount} paise was started automatically.`,
      orderId: p.orderId,
      paymentId: p.id,
      razorpayOrderId: p.razorpayOrderId,
      razorpayPaymentId: p.razorpayPaymentId,
      expectedAmount: p.order.grandTotal,
      receivedAmount: p.amount,
    });
    return { refund, payment: p };
  });
  if (!start) return 'exists';
  const { refund, payment } = start;

  try {
    const r = await gateway().createRefund(payment.razorpayPaymentId!, refund.amount, { orderNumber: payment.order.orderNumber, reason: reason.slice(0, 200) });
    await db.refund.updateMany({ where: { id: refund.id, razorpayRefundId: null }, data: { razorpayRefundId: r.id } });
    if (r.status === 'processed') await applyRefundStatus(refund.id, 'PROCESSED');
  } catch (e) {
    await db.refund.updateMany({ where: { id: refund.id, status: 'PENDING' }, data: { status: 'FAILED' } });
    await flagPaymentIssue(db, {
      kind: 'REFUND_FAILED',
      message: `Automatic refund failed: ${e instanceof GatewayError ? e.message : 'unexpected error'}. Refund this payment from the Razorpay dashboard.`,
      orderId: payment.orderId,
      paymentId: payment.id,
      razorpayOrderId: payment.razorpayOrderId,
      razorpayPaymentId: payment.razorpayPaymentId,
      receivedAmount: payment.amount,
    });
    return 'failed';
  }
  await kickEmails();
  return 'started';
}

/** Sets a refund's status and, once a payment is fully refunded, the payment and order too. */
export async function applyRefundStatus(refundId: string, status: RefundStatus) {
  await db.$transaction(async (tx) => {
    const r = await tx.refund.findUniqueOrThrow({ where: { id: refundId }, include: { payment: true } });
    if (r.status === status) return;
    if (r.status === 'PROCESSED') return; // a processed refund never goes back
    await tx.refund.update({ where: { id: r.id }, data: { status, ...(status === 'PROCESSED' ? { processedAt: new Date() } : {}) } });
    if (status === 'FAILED') await tx.returnRequest.updateMany({ where: { refundId: r.id }, data: { refundId: null, refundAmount: null } });
    if (status !== 'PROCESSED') return;
    await queueRefundEmail(tx, r.id); // same key as an earlier late-payment notice: never sent twice
    // A return refunded by this refund is now REFUNDED.
    await tx.returnRequest.updateMany({ where: { refundId: r.id, status: 'RECEIVED' }, data: { status: 'REFUNDED' } });

    const done = await tx.refund.aggregate({ where: { paymentId: r.paymentId, status: 'PROCESSED' }, _sum: { amount: true } });
    if ((done._sum.amount ?? 0) < r.payment.amount) return; // partial refund: payment stays CAPTURED
    await tx.payment.update({ where: { id: r.paymentId }, data: { status: 'REFUNDED' } });

    const rows = await tx.$queryRaw<{ id: string; status: OrderStatus }[]>`SELECT "id", "status" FROM "Order" WHERE "id" = ${r.orderId} FOR UPDATE`;
    const order = rows[0];
    // Only if the order's money is all back (no other captured payment still standing).
    const stillPaid = await tx.payment.count({ where: { orderId: r.orderId, status: 'CAPTURED' } });
    if (order && stillPaid === 0 && canTransition(order.status, 'REFUNDED')) {
      await changeOrderStatus(tx, order, 'REFUNDED', { note: `Refund ${r.razorpayRefundId ?? r.id} processed.` });
    }
  });
}

/** refund.processed / refund.failed webhooks, including refunds made in the Razorpay dashboard. */
export async function applyRefundEvent(entity: RzpRefund, status: 'PROCESSED' | 'FAILED'): Promise<'applied' | 'unknownPayment'> {
  let refund = await db.refund.findUnique({ where: { razorpayRefundId: entity.id } });
  if (!refund) {
    const payment = await db.payment.findUnique({ where: { razorpayPaymentId: entity.payment_id } });
    if (!payment) return 'unknownPayment';
    // Our own refund whose id wasn't saved yet (the webhook beat the API reply), or one from the dashboard.
    const ours = await db.refund.findFirst({ where: { paymentId: payment.id, razorpayRefundId: null, amount: entity.amount, status: 'PENDING' } });
    refund = ours
      ? await db.refund.update({ where: { id: ours.id }, data: { razorpayRefundId: entity.id } })
      : await db.refund.create({ data: { paymentId: payment.id, orderId: payment.orderId, amount: entity.amount, razorpayRefundId: entity.id, reason: 'Refund made in the Razorpay dashboard' } });
  }
  await applyRefundStatus(refund.id, status);
  if (status === 'PROCESSED') await kickEmails();
  if (status === 'FAILED') {
    const p = await db.payment.findUniqueOrThrow({ where: { id: refund.paymentId } });
    await flagPaymentIssue(db, {
      kind: 'REFUND_FAILED',
      message: `Razorpay reported refund ${entity.id} as failed. Please retry it from the Razorpay dashboard.`,
      orderId: p.orderId,
      paymentId: p.id,
      razorpayOrderId: p.razorpayOrderId,
      razorpayPaymentId: p.razorpayPaymentId,
      receivedAmount: entity.amount,
    });
  }
  return 'applied';
}
