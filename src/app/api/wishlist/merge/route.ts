import type { NextRequest } from 'next/server';
import { readJson, wishlistRoute } from '@/server/wishlist/http';
import { mergeWishlist } from '@/server/wishlist/wishlist';

/** POST /api/wishlist/merge { productIds }: add a guest's browser wishlist to the account after login. */
export function POST(request: NextRequest) {
  return wishlistRoute(request, 'write', async (userId) => mergeWishlist(userId, await readJson(request)));
}
