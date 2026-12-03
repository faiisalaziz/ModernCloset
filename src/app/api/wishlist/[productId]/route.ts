import type { NextRequest } from 'next/server';
import { wishlistRoute } from '@/server/wishlist/http';
import { removeFromWishlist } from '@/server/wishlist/wishlist';

/** DELETE /api/wishlist/<productId>: remove it from the logged-in customer's own wishlist. */
export async function DELETE(request: NextRequest, ctx: { params: Promise<{ productId: string }> }) {
  const { productId } = await ctx.params;
  return wishlistRoute(request, 'write', (userId) => removeFromWishlist(userId, productId));
}
