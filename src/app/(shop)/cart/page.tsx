import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { CartPageView } from '@/components/cart/CartPageView';
import { getCurrentUser } from '@/server/auth/session';
import { peekCart } from '@/server/cart/cart';
import { CART_COOKIE, readCartToken } from '@/server/cart/cookie';

export const metadata: Metadata = {
  title: 'Your bag',
  robots: { index: false, follow: false },
};

// Rendered on the server with the shopper's bag, so it shows at once on slow phones (no fetch after
// the JavaScript loads). The browser then refreshes it as before (merging a guest bag after login).
export default async function CartPage() {
  const [user, jar] = await Promise.all([getCurrentUser(), cookies()]);
  const initial = await peekCart({ userId: user?.id ?? null, token: readCartToken(jar.get(CART_COOKIE)?.value) });
  return <CartPageView initial={initial} />;
}
