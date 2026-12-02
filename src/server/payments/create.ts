// Starting a payment for a PENDING order: one Razorpay order per amount, reused on retries.

import { db } from '@/lib/db';
import { findOrderForViewer } from '@/server/orders/access';
import { gateway, GatewayError, PaymentConfigError, razorpayConfig } from './razorpay';

export type PaymentStart =
  | {
      ok: true;
      keyId: string;
      razorpayOrderId: string;
      amount: number;
      currency: 'INR';
      orderNumber: string;
      prefill: { name: string; email: string; contact: string };
      /** Seconds until the reservation ends; Razorpay's window closes then. */
      timeout: number;
    }
  | { ok: false; status: number; code: 'NOT_FOUND' | 'NOT_PAYABLE' | 'EXPIRED' | 'BUSY' | 'GATEWAY' | 'NOT_CONFIGURED'; error: string };


export async function startPayment(orderNumber: string, viewer: { userId: string | null; token: string | null }, now = new Date()): Promise<PaymentStart> {
  let cfg;
  try {
    cfg = razorpayConfig();
  } catch (e) {
    if (e instanceof PaymentConfigError) return { ok: false, status: 503, code: 'NOT_CONFIGURED', error: 'Online payment isn’t available right now. Please try again later.' };
    throw e;
  }

  const order = await findOrderForViewer(orderNumber, viewer);
  if (!order) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Order not found.' };
  if (order.status !== 'PENDING') return { ok: false, status: 409, code: 'NOT_PAYABLE', error: order.status === 'PAID' ? 'This order is already paid.' : 'This order can’t be paid any more.' };
  const msLeft = (order.expiresAt?.getTime() ?? 0) - now.getTime();
  if (msLeft <= 0) return { ok: false, status: 410, code: 'EXPIRED', error: 'The time to pay for this order has run out. Please check out again from your bag.' };

  const address = order.shippingAddress as { fullName?: string };
  const prefill = { name: address.fullName ?? '', email: order.email, contact: `+91${order.phone}` };
  const ok = (razorpayOrderId: string): PaymentStart => ({
    ok: true,
    keyId: cfg.keyId,
    razorpayOrderId,
    amount: order.grandTotal,
    currency: 'INR',
    orderNumber: order.orderNumber,
    prefill,
    timeout: Math.max(60, Math.floor(msLeft / 1000)),
  });

  // Under a lock on the order: reuse a Razorpay order for this amount, or reserve a slot to make one.
  const slot = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;
    const reusable = await tx.payment.findFirst({
      where: { orderId: order.id, amount: order.grandTotal, razorpayOrderId: { not: null }, status: { in: ['CREATED', 'FAILED', 'AUTHORIZED'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (reusable) return { kind: 'reuse' as const, id: reusable.razorpayOrderId! };
    // Another request is creating the Razorpay order right now (no time window: database and app clocks may differ).
    const starting = await tx.payment.findFirst({ where: { orderId: order.id, razorpayOrderId: null, status: 'CREATED' } });
    if (starting) return { kind: 'busy' as const, id: '' };
    const row = await tx.payment.create({ data: { orderId: order.id, amount: order.grandTotal, currency: 'INR', status: 'CREATED' } });
    return { kind: 'create' as const, id: row.id };
  });

  if (slot.kind === 'reuse') return ok(slot.id);
  if (slot.kind === 'busy') return { ok: false, status: 409, code: 'BUSY', error: 'Starting your payment… please try again in a moment.' };

  try {
    const rzp = await gateway().createOrder({ amount: order.grandTotal, currency: 'INR', receipt: order.orderNumber, notes: { orderId: order.id, orderNumber: order.orderNumber } });
    if (rzp.amount !== order.grandTotal || rzp.currency !== 'INR') throw new GatewayError('Razorpay returned a different amount.', 502);
    await db.payment.update({ where: { id: slot.id }, data: { razorpayOrderId: rzp.id } });
    return ok(rzp.id);
  } catch (e) {
    await db.payment.update({ where: { id: slot.id }, data: { status: 'FAILED', errorCode: 'ORDER_CREATE_FAILED', errorDescription: e instanceof GatewayError ? e.message : 'unexpected error', failedAt: new Date() } });
    console.error('[payments] could not create Razorpay order for', order.orderNumber, e instanceof GatewayError ? `${e.status} ${e.message}` : e);
    return { ok: false, status: 502, code: 'GATEWAY', error: 'Couldn’t start the payment. Please try again.' };
  }
}
