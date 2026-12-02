import type { NextRequest } from 'next/server';
import { LIMITS } from '@/server/auth/rate-limit';
import { checkoutRoute, json } from '@/server/checkout/http';
import { verifyPayment } from '@/server/payments/verify';

/**
 * POST /api/payments/verify { razorpay_order_id, razorpay_payment_id, razorpay_signature }
 * Marks the order paid only after the signature AND Razorpay's own record of the payment check out.
 */
export function POST(request: NextRequest) {
  return checkoutRoute(
    request,
    (ip) => [LIMITS.paymentIp(ip)],
    async (body) => {
      const r = await verifyPayment(body);
      if (!r.ok) {
        const { status, ...rest } = r;
        return json(rest, status);
      }
      return json(r);
    },
  );
}
