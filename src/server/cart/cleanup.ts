import { db } from '@/lib/db';

export const GUEST_CART_DAYS = 30;

/** Deletes guest carts (no user) untouched for 30 days. Their items go with them. Users' carts are kept. */
export async function deleteStaleGuestCarts(now = new Date(), days = GUEST_CART_DAYS): Promise<number> {
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const { count } = await db.cart.deleteMany({ where: { userId: null, updatedAt: { lt: cutoff } } });
  return count;
}
