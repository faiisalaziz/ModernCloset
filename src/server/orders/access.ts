import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { db } from '@/lib/db';
import { ORDER_NUMBER_PATTERN } from './number';

// Who may open /order/[orderNumber]: the customer who placed it (logged in), or a guest holding
// the secret link (?t=…). Only the SHA-256 of that token is stored. Everyone else gets a 404.

/**
 * The secret in a guest's order link. Derived from AUTH_SECRET and the order id, so every retry of
 * the same checkout gets the same working link (nothing to rotate, nothing raw stored).
 */
export function guestOrderToken(orderId: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) throw new Error('AUTH_SECRET must be set (it signs guest order links).');
  return createHmac('sha256', secret).update(`order-link:${orderId}`).digest('base64url');
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function tokenMatches(token: string | null | undefined, storedHash: string | null): boolean {
  if (!token || !storedHash || !/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const a = Buffer.from(createHash('sha256').update(token).digest('hex'));
  const b = Buffer.from(storedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function findOrderForViewer(orderNumber: string, viewer: { userId: string | null; token: string | null }) {
  if (!ORDER_NUMBER_PATTERN.test(orderNumber)) return null;
  const order = await db.order.findUnique({
    where: { orderNumber },
    include: {
      items: { orderBy: { createdAt: 'asc' } },
      statusHistory: { orderBy: { createdAt: 'asc' } },
      // Only what the customer may see about payments (no raw payloads).
      payments: { orderBy: { createdAt: 'desc' }, select: { status: true, method: true, errorDescription: true, failedAt: true, capturedAt: true } },
      refunds: { orderBy: { createdAt: 'desc' }, select: { status: true, amount: true, createdAt: true } },
      invoice: { select: { invoiceNumber: true, issuedAt: true } },
    },
  });
  if (!order) return null;
  const isOwner = !!order.userId && order.userId === viewer.userId;
  if (!isOwner && !tokenMatches(viewer.token, order.guestAccessHash)) return null;
  return order;
}

export type ViewableOrder = NonNullable<Awaited<ReturnType<typeof findOrderForViewer>>>;
