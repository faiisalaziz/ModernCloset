import type { NextRequest } from 'next/server';
import { LIMITS } from '@/server/auth/rate-limit';
import { quoteCheckout } from '@/server/checkout/checkout';
import { checkoutContext, checkoutRoute, json } from '@/server/checkout/http';

/** POST /api/checkout/quote { pincode, state? }: totals for the checkout page, from the database. */
export function POST(request: NextRequest) {
  return checkoutRoute(
    request,
    (ip) => [LIMITS.quoteIp(ip)],
    async (body) => {
      const { result, cookie } = await quoteCheckout(await checkoutContext(request), body);
      const { status, ...payload } = result as typeof result & { status?: number };
      return json(payload, result.ok ? 200 : (status ?? 400), cookie);
    },
  );
}
