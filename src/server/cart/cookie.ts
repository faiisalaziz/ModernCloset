import { createHash, randomBytes } from 'node:crypto';

// Guest carts are found by a random token in an httpOnly cookie. Only its SHA-256 hash is stored
// (Cart.sessionId), so someone reading the database can't use it to open a shopper's cart.

export const CART_COOKIE = 'mc_cart';
export const CART_COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // 30 days, same as the guest-cart cleanup

export function newCartToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashCartToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Accepts only tokens we could have issued (43 base64url characters). */
export function readCartToken(value: string | undefined | null): string | null {
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

export const cartCookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: CART_COOKIE_MAX_AGE,
};
