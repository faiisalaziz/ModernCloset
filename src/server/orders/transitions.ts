import type { Prisma } from '@/generated/prisma/client';
import { assertTransition, InvalidTransitionError, type OrderStatus } from '@/lib/orders/status';

type Tx = Prisma.TransactionClient;

const STAMP: Partial<Record<OrderStatus, 'paidAt' | 'shippedAt' | 'deliveredAt' | 'cancelledAt'>> = {
  PAID: 'paidAt',
  SHIPPED: 'shippedAt',
  DELIVERED: 'deliveredAt',
  CANCELLED: 'cancelledAt',
};

/**
 * Moves an order to a new status inside the caller's transaction and writes the history row.
 * The update only succeeds if the order is still in `from` (so two processes can't both act on it).
 * Returns false when someone else changed it first.
 */
export async function changeOrderStatus(
  tx: Tx,
  order: { id: string; status: OrderStatus },
  to: OrderStatus,
  opts: { changedById?: string | null; note?: string; extra?: Prisma.OrderUpdateManyMutationInput } = {},
): Promise<boolean> {
  assertTransition(order.status, to);
  const stamp = STAMP[to];
  const { count } = await tx.order.updateMany({
    where: { id: order.id, status: order.status },
    data: { status: to, ...(stamp ? { [stamp]: new Date() } : {}), ...opts.extra },
  });
  if (count === 0) return false;
  await tx.orderStatusHistory.create({
    data: { orderId: order.id, fromStatus: order.status, toStatus: to, changedById: opts.changedById ?? null, note: opts.note ?? null },
  });
  return true;
}

export { InvalidTransitionError };
