// A customer cancelling their own order. One transaction with the order row locked, so a double click,
// a second tab or a payment arriving at the same moment can't race it.

import { z } from 'zod';
import { db } from '@/lib/db';
import { customerCanCancel } from '@/lib/orders/cancel-rules';
import type { OrderStatus } from '@/lib/orders/status';
import { changeOrderStatus } from '@/server/orders/transitions';
import { releasePendingOrder } from '@/server/orders/release';
import { ORDER_NUMBER_PATTERN } from '@/server/orders/number';
import { kickEmails } from '@/server/email/outbox';
import { queueOrderCancelled } from '@/server/payments/emails';

export const cancelSchema = z.strictObject({
  orderNumber: z.string().regex(ORDER_NUMBER_PATTERN),
  reason: z.string().trim().max(300).optional().transform((v) => v || null),
});

export type CancelResult = { ok: true; refundRequested: boolean; message: string } | { ok: false; status: number; message: string };

export async function cancelMyOrder(userId: string, raw: unknown): Promise<CancelResult> {
  const input = cancelSchema.safeParse(raw);
  if (!input.success) return { ok: false, status: 400, message: 'Invalid request.' };
  const { orderNumber, reason } = input.data;
  const note = reason ? `Cancelled by the customer: ${reason}` : 'Cancelled by the customer.';

  const result = await db.$transaction(async (tx): Promise<CancelResult> => {
    // Ownership is part of the lookup: someone else's order number is simply "not found".
    const rows = await tx.$queryRaw<{ id: string; status: OrderStatus; grandTotal: number }[]>`
      SELECT "id", "status", "grandTotal" FROM "Order" WHERE "orderNumber" = ${orderNumber} AND "userId" = ${userId} FOR UPDATE`;
    const order = rows[0];
    if (!order) return { ok: false, status: 404, message: 'Order not found.' };
    if (!customerCanCancel(order.status)) {
      return { ok: false, status: 409, message: order.status === 'CANCELLED' ? 'This order is already cancelled.' : 'This order is already being packed or shipped, so it can’t be cancelled here. Please contact us.' };
    }

    if (order.status === 'PENDING') {
      await releasePendingOrder(tx, order.id, note, 'CUSTOMER', userId);
      await queueOrderCancelled(tx, order.id, { paid: false, byStore: false });
      return { ok: true, refundRequested: false, message: 'Your order has been cancelled.' };
    }

    // PAID, not yet packing: cancel now, put the stock back (RETURN movements), and ask an admin to approve the refund.
    await changeOrderStatus(tx, { id: order.id, status: 'PAID' }, 'CANCELLED', { note, changedById: userId, extra: { cancelReason: 'CUSTOMER' } });
    const items = await tx.orderItem.findMany({ where: { orderId: order.id }, select: { variantId: true, quantity: true }, orderBy: { variantId: 'asc' } });
    for (const i of items) {
      await tx.$executeRaw`UPDATE "ProductVariant" SET "stock" = "stock" + ${i.quantity}, "updatedAt" = now() WHERE "id" = ${i.variantId}`;
    }
    await tx.stockMovement.createMany({ data: items.map((i) => ({ variantId: i.variantId, change: i.quantity, reason: 'RETURN' as const, refType: 'Order', refId: order.id, createdById: userId })) });
    await tx.refundRequest.create({ data: { orderId: order.id, amount: order.grandTotal, reason, requestedById: userId } });
    await queueOrderCancelled(tx, order.id, { paid: true, byStore: false });
    return { ok: true, refundRequested: true, message: 'Your order has been cancelled. Your refund has been requested; we’ll email you once it’s on its way.' };
  });
  if (result.ok) await kickEmails();
  return result;
}
