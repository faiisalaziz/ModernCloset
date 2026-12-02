import { NextResponse, type NextRequest } from 'next/server';
import type { CartResponse } from '@/lib/cart/types';
import { clientIp, enforceLimits, LIMITS, RateLimitError } from '@/server/auth/rate-limit';
import { getCurrentUser } from '@/server/auth/session';
import type { CartOwner, CartResult } from './cart';
import { CART_COOKIE, cartCookieOptions, readCartToken } from './cookie';

// Shared plumbing for the /api/cart routes: rate limits, same-origin check for changes,
// who owns the cart (user or guest cookie), JSON parsing and the cookie on the way out.

const MAX_BODY = 2_000; // bytes; cart requests are tiny

export class BadRequest extends Error {}

/** Parses a small JSON body. Anything else (wrong type, too big, not JSON) is a 400. */
export async function readJson(request: NextRequest): Promise<unknown> {
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) throw new BadRequest('Send JSON.');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new BadRequest('Request too large.');
  try {
    return JSON.parse(text);
  } catch {
    throw new BadRequest('Invalid JSON.');
  }
}

/** Changes must come from our own pages (blocks other sites posting to the cart with the shopper's cookie). */
export function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return request.headers.get('sec-fetch-site') !== 'cross-site';
  try {
    return new URL(origin).host === request.headers.get('host');
  } catch {
    return false;
  }
}

export async function cartRoute(request: NextRequest, kind: 'read' | 'write', handler: (owner: CartOwner) => Promise<CartResult>) {
  const json = (body: CartResponse, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

  if (kind === 'write' && !sameOrigin(request)) return json({ ok: false, error: 'Request blocked.' }, 403);
  const ip = clientIp(request.headers);
  try {
    await enforceLimits(kind === 'read' ? LIMITS.cartReadIp(ip) : LIMITS.cartWriteIp(ip));
  } catch (e) {
    if (e instanceof RateLimitError) {
      const res = json({ ok: false, error: 'You’re going a bit fast. Please wait a moment and try again.' }, 429);
      res.headers.set('Retry-After', String(e.retryAfterSeconds));
      return res;
    }
    throw e;
  }

  const user = await getCurrentUser();
  const owner: CartOwner = { userId: user?.id ?? null, token: readCartToken(request.cookies.get(CART_COOKIE)?.value) };

  let result: CartResult;
  try {
    result = await handler(owner);
  } catch (e) {
    if (e instanceof BadRequest) return json({ ok: false, error: e.message }, 400);
    throw e;
  }

  const res = result.ok ? json({ ok: true, cart: result.cart }) : json({ ok: false, error: result.error, cart: result.cart }, result.status);
  if (result.cookie.set) res.cookies.set(CART_COOKIE, result.cookie.set, cartCookieOptions);
  else if (result.cookie.clear) res.cookies.set(CART_COOKIE, '', { ...cartCookieOptions, maxAge: 0 });
  return res;
}
