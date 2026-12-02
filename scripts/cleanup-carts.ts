// npm run carts:cleanup — deletes guest carts untouched for 30 days.
// Same job as /api/cron/cart-cleanup, for hosts without Vercel Cron (run it daily from any scheduler).
import 'dotenv/config';
import { db } from '../src/lib/db';
import { deleteStaleGuestCarts, GUEST_CART_DAYS } from '../src/server/cart/cleanup';

const deleted = await deleteStaleGuestCarts();
console.log(`Deleted ${deleted} guest cart(s) older than ${GUEST_CART_DAYS} days.`);
await db.$disconnect();
