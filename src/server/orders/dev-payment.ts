// DEVELOPMENT ONLY: marks an order PAID without a payment, so the rest of the flow can be tested
// before Razorpay exists. Refuses to run when NODE_ENV is "production".

import { db } from '@/lib/db';
import { changeOrderStatus } from './transitions';
import { findOrderForViewer } from './access';

export const devPaymentsEnabled = () => process.env.NODE_ENV !== 'production';

export type DevPayResult = { ok: true } | { ok: false; status: number; error: string };

export async function markPaidForDev(orderNumber: string, viewer: { userId: string | null; token: string | null }, now = new Date()): Promise<DevPayResult> {
  if (!devPaymentsEnabled()) return { ok: false, status: 404, error: 'Not found.' };
  const order = await findOrderForViewer(orderNumber, viewer);
  if (!order) return { ok: false, status: 404, error: 'Not found.' };
  if (order.status !== 'PENDING') return { ok: false, status: 409, error: `This order is ${order.status.toLowerCase()}, not awaiting payment.` };
  if (order.expiresAt && order.expiresAt <= now) return { ok: false, status: 409, error: 'The payment window for this order has expired.' };

  return db.$transaction(async (tx) => {
    const moved = await changeOrderStatus(tx, { id: order.id, status: 'PENDING' }, 'PAID', { note: 'DEV ONLY: marked paid without a payment.', changedById: viewer.userId });
    if (!moved) return { ok: false as const, status: 409, error: 'This order changed. Please reload.' };
    // The reservation becomes a sale: units leave both stock and reservedStock.
    const items = [...order.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
    for (const it of items) {
      await tx.$executeRaw`UPDATE "ProductVariant" SET "stock" = "stock" - ${it.quantity}, "reservedStock" = "reservedStock" - ${it.quantity}, "updatedAt" = now() WHERE "id" = ${it.variantId}`;
      await tx.stockMovement.create({ data: { variantId: it.variantId, change: -it.quantity, reason: 'SALE', refType: 'Order', refId: order.id, createdById: viewer.userId } });
    }
    // The bought items leave the bag.
    if (order.sourceCartId) await tx.cartItem.deleteMany({ where: { cartId: order.sourceCartId, variantId: { in: items.map((i) => i.variantId) } } });
    return { ok: true as const };
  });
}
