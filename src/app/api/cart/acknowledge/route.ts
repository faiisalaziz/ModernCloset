import type { NextRequest } from 'next/server';
import { acknowledgeChanges } from '@/server/cart/cart';
import { cartRoute } from '@/server/cart/http';

/** POST /api/cart/acknowledge: the shopper has seen the price and quantity changes ("Got it"). */
export function POST(request: NextRequest) {
  return cartRoute(request, 'write', (owner) => acknowledgeChanges(owner));
}
