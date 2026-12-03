import type { NextRequest } from 'next/server';
import { applyCouponCode, removeCoupon } from '@/server/cart/cart';
import { cartRoute, readJson } from '@/server/cart/http';

/** POST /api/cart/coupon { code }: apply a coupon (every rule is checked on the server). */
export function POST(request: NextRequest) {
  return cartRoute(request, 'write', async (owner) => applyCouponCode(owner, await readJson(request)));
}

/** DELETE /api/cart/coupon: remove the bag's coupon. */
export function DELETE(request: NextRequest) {
  return cartRoute(request, 'write', (owner) => removeCoupon(owner));
}
