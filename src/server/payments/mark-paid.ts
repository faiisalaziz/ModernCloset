// markOrderPaid: the ONE place an order becomes paid. Used by the browser verify call and the
// webhook, in whichever order they arrive. Safe to call any number of times.

import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { getSettings } from '@/server/settings';
import { changeOrderStatus } from '@/server/orders/transitions';
import type { OrderStatus } from '@/lib/orders/status';
import { nextInvoiceNumber } from './invoice';
import { kickEmails } from '@/server/email/outbox';
import { queueLowStockAlerts, queueOrderPaid } from './emails';
import { refundPayment } from './refund';
import { recordRedemption } from '@/server/coupons/redeem';
import type { RzpPayment } from './razorpay';
import { safePayment } from './razorpay';

const PAID_OR_LATER: OrderStatus[] = ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'RETURN_REQUESTED', 'RETURNED'];

export type MarkPaidResult =
  | { result: 'paid' } // PENDING → PAID: the reservation became a sale
  | { result: 'latePaid' } // CANCELLED (expired) → PAID: stock was still there and was taken now
  | { result: 'alreadyPaid' } // nothing changed (second call, or the other path got there first)
  | { result: 'refunding'; reason: string }; // couldn't be fulfilled (late payment, stock gone; or paid twice): refund started

type Tx = Prisma.TransactionClient;

/** Locks the order row so verify and webhook can't both act on it at the same time. */
async function lockOrder(tx: Tx, orderId: string) {
  const rows = await tx.$queryRaw<{ id: string; status: OrderStatus; cancelReason: string | null }[]>`
    SELECT "id", "status", "cancelReason"::text AS "cancelReason" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
  return rows[0] ?? null;
}

/**
 * Marks the order paid for a CAPTURED Razorpay payment whose amount, currency and order have
 * already been checked against our Payment row (see confirm.ts).
 *
 * In one transaction: Payment → CAPTURED; order → PAID with paidAt; stock: reservedStock becomes a
 * real deduction (or, for a late payment, stock is taken directly if still free); SALE movements;
 * status history; the next invoice number; the bought lines leave the bag.
 */
export async function markOrderPaid(orderId: string, paymentRowId: string, payment: RzpPayment, now = new Date()): Promise<MarkPaidResult> {
  const settings = await getSettings();

  const outcome = await db.$transaction(
    async (tx): Promise<MarkPaidResult & { invoiceNumber?: string }> => {
      const order = await lockOrder(tx, orderId);
      if (!order) throw new Error(`Order ${orderId} not found`);

      // Record the capture on this Payment row (idempotent).
      await tx.payment.updateMany({
        where: { id: paymentRowId, status: { in: ['CREATED', 'AUTHORIZED', 'FAILED'] } },
        data: {
          status: 'CAPTURED',
          razorpayPaymentId: payment.id,
          method: payment.method ?? null,
          capturedAt: now,
          rawPayload: safePayment(payment) as Prisma.InputJsonValue,
          errorCode: null,
          errorDescription: null,
          errorSource: null,
        },
      });

      if (PAID_OR_LATER.includes(order.status)) {
        // Already paid. If it was paid by a DIFFERENT payment, this one is a double charge: refund it.
        const other = await tx.payment.findFirst({ where: { orderId, status: { in: ['CAPTURED', 'REFUNDED'] }, id: { not: paymentRowId } }, select: { id: true } });
        if (other) return { result: 'refunding', reason: 'Paid twice for the same order.' };
        return { result: 'alreadyPaid' };
      }
      if (order.status === 'REFUNDED') return { result: 'alreadyPaid' };
      // Cancelled by the customer, by staff or replaced by a newer checkout: never revive it, refund instead.
      if (order.status === 'CANCELLED' && order.cancelReason !== 'EXPIRED') {
        return { result: 'refunding', reason: 'Paid after the order had been cancelled.' };
      }

      const items = await tx.orderItem.findMany({ where: { orderId }, select: { variantId: true, quantity: true }, orderBy: { variantId: 'asc' } });
      const ids = items.map((i) => i.variantId);
      await tx.$queryRaw`SELECT "id" FROM "ProductVariant" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
      const hasReservation = order.status === 'PENDING';

      if (!hasReservation) {
        // Late payment: the reservation was released. Only fulfil it if EVERY line is still free.
        const variants = await tx.productVariant.findMany({ where: { id: { in: ids } }, select: { id: true, stock: true, reservedStock: true, isActive: true } });
        const free = new Map(variants.map((v) => [v.id, v.isActive ? v.stock - v.reservedStock : 0]));
        if (items.some((i) => (free.get(i.variantId) ?? 0) < i.quantity)) {
          return { result: 'refunding', reason: 'Paid after the reservation expired and the stock was no longer available.' };
        }
      }

      for (const i of items) {
        if (hasReservation) {
          await tx.$executeRaw`UPDATE "ProductVariant" SET "stock" = "stock" - ${i.quantity}, "reservedStock" = "reservedStock" - ${i.quantity}, "updatedAt" = now() WHERE "id" = ${i.variantId}`;
        } else {
          await tx.$executeRaw`UPDATE "ProductVariant" SET "stock" = "stock" - ${i.quantity}, "updatedAt" = now() WHERE "id" = ${i.variantId}`;
        }
      }
      await tx.stockMovement.createMany({ data: items.map((i) => ({ variantId: i.variantId, change: -i.quantity, reason: 'SALE' as const, refType: 'Order', refId: orderId })) });

      const moved = await changeOrderStatus(tx, { id: order.id, status: order.status }, 'PAID', {
        note: hasReservation ? `Payment ${payment.id} captured.` : `Payment ${payment.id} captured after the reservation expired; stock was still available and has been taken.`,
        extra: hasReservation ? undefined : { cancelReason: null, cancelledAt: null },
      });
      if (!moved) throw new Error('Order changed while being marked paid'); // lock makes this unreachable

      const { invoiceNumber, financialYear } = await nextInvoiceNumber(tx, settings['invoice.prefix'], now);
      // The seller's details are frozen on the invoice, so later settings changes never alter it.
      const seller = { name: settings['business.name'], gstin: settings['business.gstin'], address: settings['business.address'], state: settings['business.state'] };
      await tx.invoice.create({ data: { orderId, invoiceNumber, financialYear, issuedAt: now, seller } });

      // The bought lines leave the bag (anything added since stays).
      const src = await tx.order.findUnique({ where: { id: orderId }, select: { sourceCartId: true } });
      if (src?.sourceCartId) await tx.cartItem.deleteMany({ where: { cartId: src.sourceCartId, variantId: { in: ids } } });

      // The coupon use becomes a redemption only now that the order is paid.
      await recordRedemption(tx, orderId, !hasReservation);

      // Emails are queued with the payment (sent after commit; a provider outage can't undo the payment).
      await queueOrderPaid(tx, orderId);
      await queueLowStockAlerts(tx, ids, now);

      return { result: hasReservation ? 'paid' : 'latePaid', invoiceNumber };
    },
    { timeout: 15_000 },
  );

  if (outcome.result === 'paid' || outcome.result === 'latePaid') {
    await kickEmails();
    return { result: outcome.result };
  }
  if (outcome.result === 'refunding') {
    const twice = outcome.reason.startsWith('Paid twice');
    const afterCancel = outcome.reason.startsWith('Paid after the order had been cancelled');
    await refundPayment(paymentRowId, outcome.reason, {
      kind: twice ? 'DUPLICATE_PAYMENT' : 'LATE_PAYMENT_REFUNDED',
      notify: twice ? null : afterCancel ? 'cancelled' : 'soldOut',
    });
    return { result: 'refunding', reason: outcome.reason };
  }
  return { result: 'alreadyPaid' };
}
