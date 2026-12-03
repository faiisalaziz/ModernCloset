import type { NextRequest } from 'next/server';
import { readJson, wishlistRoute } from '@/server/wishlist/http';
import { addToWishlist, wishlistIds } from '@/server/wishlist/wishlist';

/** GET /api/wishlist: the logged-in customer's saved product ids ({ authenticated: false } for guests). */
export function GET(request: NextRequest) {
  return wishlistRoute(request, 'read', async (userId) => ({ ok: true, ids: await wishlistIds(userId) }));
}

/** POST /api/wishlist { productId }: save a product. */
export function POST(request: NextRequest) {
  return wishlistRoute(request, 'write', async (userId) => addToWishlist(userId, await readJson(request)));
}
