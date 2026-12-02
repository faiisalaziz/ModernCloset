import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { LIMITS } from '@/server/auth/rate-limit';
import { getCurrentUser } from '@/server/auth/session';
import { checkoutRoute, json } from '@/server/checkout/http';
import { startPayment } from '@/server/payments/create';

const bodySchema = z.strictObject({
  orderNumber: z.string().regex(/^WEB-\d{4}-\d{6,}$/),
  token: z.string().max(100).optional(),
});

/** POST /api/payments/create { orderNumber, token? }: a Razorpay order for this PENDING order (reused on retry). */
export function POST(request: NextRequest) {
  return checkoutRoute(
    request,
    (ip) => [LIMITS.paymentIp(ip)],
    async (raw) => {
      const body = bodySchema.safeParse(raw);
      if (!body.success) return json({ ok: false, error: 'Invalid request.' }, 400);
      const user = await getCurrentUser();
      const r = await startPayment(body.data.orderNumber, { userId: user?.id ?? null, token: body.data.token ?? null });
      if (!r.ok) {
        const { status, ...rest } = r;
        return json(rest, status);
      }
      return json(r);
    },
  );
}
