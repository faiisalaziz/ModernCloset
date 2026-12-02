import type { NextRequest } from 'next/server';
import { addItem } from '@/server/cart/cart';
import { cartRoute, readJson } from '@/server/cart/http';

/** POST /api/cart/items { variantId, quantity }: add to the cart. Any other field (price, total…) is rejected. */
export function POST(request: NextRequest) {
  return cartRoute(request, 'write', async (owner) => addItem(owner, await readJson(request)));
}
