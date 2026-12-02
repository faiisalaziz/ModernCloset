import type { NextRequest } from 'next/server';
import { clearCart, getCart } from '@/server/cart/cart';
import { cartRoute } from '@/server/cart/http';

/** GET /api/cart: the cart with server-calculated prices and totals. */
export function GET(request: NextRequest) {
  return cartRoute(request, 'read', (owner) => getCart(owner));
}

/** DELETE /api/cart: empty the cart. */
export function DELETE(request: NextRequest) {
  return cartRoute(request, 'write', (owner) => clearCart(owner));
}
