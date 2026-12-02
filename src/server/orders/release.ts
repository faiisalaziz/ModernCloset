// Giving back stock held by unpaid orders: when the payment window expires, or when the same bag
// starts a new checkout. Always inside a transaction, together with the status change.

import type { CancelReason, Prisma } from '@/generated/prisma/client';
import { changeOrderStatus } from './transitions';

type Tx = Prisma.TransactionClient;

/**
 * Cancels a PENDING order and releases its reservation (reservedStock down, RELEASE movement).
 * Does nothing (returns false) if the order is no longer PENDING, e.g. it was just paid.
 */
export async function releasePendingOrder(
  tx: Tx,
  orderId: string,
  note: string,
  reason: CancelReason,
  changedById: string | null = null,
): Promise<boolean> {
  const moved = await changeOrderStatus(tx, { id: orderId, status: 'PENDING' }, 'CANCELLED', { note, changedById, extra: { cancelReason: reason } });
  if (!moved) return false;
  // Same lock order as checkout (variant id) so the two can't deadlock.
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { variantId: true, quantity: true }, orderBy: { variantId: 'asc' } });
  for (const it of items) {
    await tx.$executeRaw`UPDATE "ProductVariant" SET "reservedStock" = "reservedStock" - ${it.quantity}, "updatedAt" = now() WHERE "id" = ${it.variantId}`;
    await tx.stockMovement.create({ data: { variantId: it.variantId, change: -it.quantity, reason: 'RELEASE', refType: 'Order', refId: orderId, createdById: changedById } });
  }
  return true;
}

export const EXPIRED_NOTE = 'Payment window expired; reserved stock released.';

/** Expired PENDING orders holding any of these variants (released before new reservations are made). */
export async function releaseExpiredFor(tx: Tx, variantIds: string[], now = new Date()): Promise<number> {
  const expired = await tx.order.findMany({
    where: { status: 'PENDING', expiresAt: { lte: now }, items: { some: { variantId: { in: variantIds } } } },
    select: { id: true },
  });
  let n = 0;
  for (const o of expired) if (await releasePendingOrder(tx, o.id, EXPIRED_NOTE, 'EXPIRED')) n++;
  return n;
}

// The scheduled expiry job (which asks Razorpay first) is src/server/jobs/expire.ts.
