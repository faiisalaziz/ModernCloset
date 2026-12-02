import type { NextRequest } from 'next/server';
import { LIMITS } from '@/server/auth/rate-limit';
import { createOrder } from '@/server/checkout/checkout';
import { checkoutContext, checkoutRoute, json } from '@/server/checkout/http';

/**
 * POST /api/checkout/create-order
 * { idempotencyKey, quoteFingerprint, contact, address | { savedAddressId }, saveAddress }
 * Any price or total in the body is rejected; the server prices the order from the database.
 */
export function POST(request: NextRequest) {
  return checkoutRoute(
    request,
    (ip) => [LIMITS.orderIp(ip)],
    async (body) => {
      const { response, cookie } = await createOrder(await checkoutContext(request), body);
      const { status, ...payload } = response as typeof response & { status?: number };
      return json(payload, response.ok ? 200 : (status ?? 400), cookie);
    },
  );
}
