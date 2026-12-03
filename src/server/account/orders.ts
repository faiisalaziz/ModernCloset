// A customer's own orders. EVERY query here includes userId: an order number from the URL alone
// never reaches another customer's order (it simply isn't found).

import { db } from '@/lib/db';
import { ORDER_NUMBER_PATTERN } from '@/server/orders/number';

export const ORDERS_PAGE_SIZE = 10;

export async function listMyOrders(userId: string, page = 1) {
  const p = Math.max(1, Math.min(page, 1000));
  const where = { userId };
  const [rows, total] = await Promise.all([
    db.order.findMany({
      where,
      orderBy: { placedAt: 'desc' },
      skip: (p - 1) * ORDERS_PAGE_SIZE,
      take: ORDERS_PAGE_SIZE,
      select: {
        orderNumber: true,
        status: true,
        placedAt: true,
        grandTotal: true,
        expiresAt: true,
        items: { orderBy: { createdAt: 'asc' }, select: { productName: true, imageUrl: true, quantity: true } },
      },
    }),
    db.order.count({ where }),
  ]);
  return { rows, total, page: p, pages: Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE)) };
}

export async function getMyOrder(userId: string, orderNumber: string) {
  if (!ORDER_NUMBER_PATTERN.test(orderNumber)) return null;
  return db.order.findFirst({
    where: { orderNumber, userId },
    include: {
      items: { orderBy: { createdAt: 'asc' }, include: { variant: { select: { product: { select: { slug: true, status: true } } } } } },
      statusHistory: { orderBy: { createdAt: 'asc' }, select: { id: true, toStatus: true, createdAt: true, note: true } },
      payments: { orderBy: { createdAt: 'desc' }, select: { status: true, method: true, errorDescription: true, capturedAt: true } },
      refunds: { orderBy: { createdAt: 'desc' }, select: { status: true, amount: true } },
      refundRequests: { orderBy: { createdAt: 'desc' }, select: { status: true, amount: true, createdAt: true } },
      invoice: { select: { invoiceNumber: true, issuedAt: true } },
    },
  });
}

export type MyOrder = NonNullable<Awaited<ReturnType<typeof getMyOrder>>>;
