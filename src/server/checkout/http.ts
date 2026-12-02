import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { db } from '@/lib/db';
import { clientIp, enforceLimits, RateLimitError, type Limit } from '@/server/auth/rate-limit';
import { getCurrentUser } from '@/server/auth/session';
import { BadRequest, readJson, sameOrigin } from '@/server/cart/http';
import { CART_COOKIE, cartCookieOptions, readCartToken } from '@/server/cart/cookie';
import type { CookieChange } from '@/server/cart/cart';
import type { CheckoutContext } from './checkout';

/**
 * A session whose account is now blocked. (getCurrentUser() returns null for blocked users too, so
 * without this they would simply carry on as a guest.)
 */
export async function sessionIsBlocked(): Promise<boolean> {
  const [session, user] = await Promise.all([auth(), getCurrentUser()]);
  const id = session?.user?.id;
  if (!id || user) return false;
  return !!(await db.user.findFirst({ where: { id, isBlocked: true }, select: { id: true } }));
}

/** Who is checking out: the user (if any), whether their account is blocked, and their bag. */
export async function checkoutContext(request: NextRequest): Promise<CheckoutContext> {
  const [user, blockedSession] = await Promise.all([getCurrentUser(), sessionIsBlocked()]);
  return {
    owner: { userId: user?.id ?? null, token: readCartToken(request.cookies.get(CART_COOKIE)?.value) },
    user: user ? { id: user.id, email: user.email, emailVerified: user.emailVerified, phone: user.phone } : null,
    blockedSession,
  };
}

export function json(body: unknown, status = 200, cookie: CookieChange = {}) {
  const res = NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  if (cookie.set) res.cookies.set(CART_COOKIE, cookie.set, cartCookieOptions);
  else if (cookie.clear) res.cookies.set(CART_COOKIE, '', { ...cartCookieOptions, maxAge: 0 });
  return res;
}

/** Same-origin, rate-limited, JSON-body POST handler. */
export async function checkoutRoute(request: NextRequest, limits: (ip: string) => Limit[], handler: (body: unknown) => Promise<Response>) {
  if (!sameOrigin(request)) return json({ ok: false, code: 'CONFLICT', error: 'Request blocked.' }, 403);
  try {
    await enforceLimits(...limits(clientIp(request.headers)));
  } catch (e) {
    if (e instanceof RateLimitError) {
      const res = json({ ok: false, code: 'RATE_LIMITED', error: 'Too many attempts. Please wait a moment and try again.' }, 429);
      res.headers.set('Retry-After', String(e.retryAfterSeconds));
      return res;
    }
    throw e;
  }
  let body: unknown;
  try {
    body = await readJson(request);
  } catch (e) {
    if (e instanceof BadRequest) return json({ ok: false, code: 'INVALID', error: e.message }, 400);
    throw e;
  }
  return handler(body);
}
