// Shared by the verify endpoint and the webhook: given a payment Razorpay says exists, check it
// against our records and only then mark the order paid.

import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { kickEmails } from '@/server/email/outbox';
import { queuePaymentFailed } from './emails';
import { flagPaymentIssue } from './issues';
import { markOrderPaid, type MarkPaidResult } from './mark-paid';
import { gateway, GatewayError, safePayment, type RzpPayment } from './razorpay';

export type PaymentRow = { id: string; orderId: string; amount: number; currency: string; razorpayOrderId: string | null; order: { grandTotal: number; orderNumber: string } };

export type ConfirmResult = MarkPaidResult | { result: 'mismatch' } | { result: 'failed'; message: string } | { result: 'notCaptured' };

export const paymentRowInclude = { order: { select: { grandTotal: true, orderNumber: true } } } as const;

/** A failed attempt: keep the details, leave the order PENDING so the customer can retry. Never overwrites a capture. */
export async function recordPaymentFailure(row: PaymentRow, p: RzpPayment): Promise<void> {
  await db.payment.updateMany({
    where: { id: row.id, status: { in: ['CREATED', 'FAILED', 'AUTHORIZED'] } },
    data: {
      status: 'FAILED',
      method: p.method ?? null,
      errorCode: p.error_code ?? null,
      errorDescription: p.error_description ?? null,
      errorSource: p.error_source ?? null,
      failedAt: new Date(),
      rawPayload: safePayment(p) as Prisma.InputJsonValue,
    },
  });
  // Tell the customer they can retry (once per failed attempt; only while the order still waits for payment).
  await queuePaymentFailed(db, row.id);
  await kickEmails();
}

/**
 * The payment must be for OUR Razorpay order, in INR, for exactly the amount we asked for (which is
 * the order's grand total). Anything else is never marked paid: it goes to the admin review queue.
 */
export async function confirmPayment(row: PaymentRow, p: RzpPayment): Promise<ConfirmResult> {
  const problems: string[] = [];
  if (!row.razorpayOrderId || p.order_id !== row.razorpayOrderId) problems.push(`payment belongs to Razorpay order ${p.order_id ?? 'none'}, expected ${row.razorpayOrderId}`);
  if (p.currency !== 'INR' || row.currency !== 'INR') problems.push(`currency ${p.currency}`);
  if (p.amount !== row.amount) problems.push(`amount ${p.amount} paise, expected ${row.amount}`);
  if (row.amount !== row.order.grandTotal) problems.push(`payment row amount ${row.amount} differs from order total ${row.order.grandTotal}`);
  if (problems.length) {
    await flagPaymentIssue(db, {
      kind: 'AMOUNT_MISMATCH',
      message: `Payment for ${row.order.orderNumber} doesn’t match: ${problems.join('; ')}. The order was NOT marked paid.`,
      orderId: row.orderId,
      paymentId: row.id,
      razorpayOrderId: p.order_id,
      razorpayPaymentId: p.id,
      expectedAmount: row.amount,
      receivedAmount: p.amount,
      details: safePayment(p) as Prisma.InputJsonValue,
    });
    return { result: 'mismatch' };
  }

  if (p.status === 'failed') {
    await recordPaymentFailure(row, p);
    return { result: 'failed', message: p.error_description ?? 'The payment failed.' };
  }

  let payment = p;
  if (payment.status === 'authorized') {
    // Normally Razorpay captures automatically; if the account is set to manual capture, we capture here.
    try {
      payment = await gateway().capturePayment(payment.id, row.amount);
    } catch (e) {
      await flagPaymentIssue(db, {
        kind: 'CAPTURE_FAILED',
        message: `Could not capture authorised payment for ${row.order.orderNumber}: ${e instanceof GatewayError ? e.message : 'unexpected error'}.`,
        orderId: row.orderId,
        paymentId: row.id,
        razorpayOrderId: p.order_id,
        razorpayPaymentId: p.id,
        expectedAmount: row.amount,
        receivedAmount: p.amount,
      });
      return { result: 'notCaptured' };
    }
  }
  if (payment.status !== 'captured' && payment.status !== 'refunded') return { result: 'notCaptured' };
  return markOrderPaid(row.orderId, row.id, payment);
}
