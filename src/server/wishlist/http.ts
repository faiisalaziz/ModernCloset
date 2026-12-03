// Plumbing for /api/wishlist: same guards as the cart APIs (rate limits, same-origin for changes, JSON only).
import { NextResponse, type NextRequest } from 'next/server';
import { clientIp, enforceLimits, LIMITS, RateLimitError } from '@/server/auth/rate-limit';
import { getCurrentUser } from '@/server/auth/session';
import { BadRequest, readJson, sameOrigin } from '@/server/cart/http';
import type { WishlistResult } from './wishlist';

export { readJson };

export async function wishlistRoute(request: NextRequest, kind: 'read' | 'write', handler: (userId: string) => Promise<WishlistResult>) {
  const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  if (kind === 'write' && !sameOrigin(request)) return json({ ok: false, error: 'Request blocked.' }, 403);
  try {
    const ip = clientIp(request.headers);
    await enforceLimits(kind === 'read' ? LIMITS.cartReadIp(ip) : LIMITS.cartWriteIp(ip));
  } catch (e) {
    if (e instanceof RateLimitError) return json({ ok: false, error: 'You’re going a bit fast. Please wait a moment.' }, 429);
    throw e;
  }
  const user = await getCurrentUser();
  // Guests keep their wishlist in the browser; the server only stores accounts' lists.
  if (!user) return kind === 'read' ? json({ ok: true, authenticated: false, ids: [] }) : json({ ok: false, error: 'Please log in.' }, 401);
  try {
    const r = await handler(user.id);
    return r.ok ? json({ ok: true, authenticated: true, ids: r.ids }) : json({ ok: false, error: r.error }, r.status);
  } catch (e) {
    if (e instanceof BadRequest) return json({ ok: false, error: e.message }, 400);
    throw e;
  }
}
