// POST /api/payments/verify: the browser's report after Razorpay Checkout says "success".
// Trusted only after (1) the signature checks out with our key secret and (2) Razorpay's own API
// confirms the payment is captured, for our order, for the right amount.

import { z } from 'zod';
import { db } from '@/lib/db';
import { confirmPayment, paymentRowInclude } from './confirm';
import { gateway, GatewayError, razorpayConfig } from './razorpay';
import { checkoutSignatureValid } from './signature';

export const verifySchema = z.strictObject({
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]{6,40}$/),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]{6,40}$/),
  razorpay_signature: z.string().regex(/^[a-fA-F0-9]{64}$/),
});

export type VerifyResult =
  | { ok: true; status: 'paid' | 'alreadyPaid' | 'latePaid'; orderNumber: string }
  | { ok: false; status: number; code: 'INVALID' | 'BAD_SIGNATURE' | 'MISMATCH' | 'FAILED' | 'PENDING' | 'REFUNDING' | 'GATEWAY'; error: string; orderNumber?: string };

export async function verifyPayment(raw: unknown): Promise<VerifyResult> {
  const input = verifySchema.safeParse(raw);
  if (!input.success) return { ok: false, status: 400, code: 'INVALID', error: 'Invalid payment details.' };
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = input.data;

  const row = await db.payment.findUnique({ where: { razorpayOrderId: razorpay_order_id }, include: paymentRowInclude });
  // Sign with the Razorpay order id WE stored (an unknown id simply can't verify).
  if (!row?.razorpayOrderId || !checkoutSignatureValid(row.razorpayOrderId, razorpay_payment_id, razorpay_signature, razorpayConfig().keySecret)) {
    console.warn('[payments] rejected checkout signature for', razorpay_order_id);
    return { ok: false, status: 400, code: 'BAD_SIGNATURE', error: 'We couldn’t verify this payment.' };
  }
  const orderNumber = row.order.orderNumber;

  let payment;
  try {
    payment = await gateway().fetchPayment(razorpay_payment_id);
  } catch (e) {
    console.error('[payments] fetch payment failed', razorpay_payment_id, e instanceof GatewayError ? e.message : e);
    // The webhook will still confirm it; tell the shopper we're checking.
    return { ok: false, status: 502, code: 'GATEWAY', error: 'We’re confirming your payment with the bank. This page will update shortly.', orderNumber };
  }

  const r = await confirmPayment(row, payment);
  switch (r.result) {
    case 'paid':
    case 'alreadyPaid':
    case 'latePaid':
      return { ok: true, status: r.result, orderNumber };
    case 'mismatch':
      return { ok: false, status: 409, code: 'MISMATCH', error: 'Something didn’t match on this payment, so we’ve held it for a quick manual check. We’ll email you.', orderNumber };
    case 'failed':
      return { ok: false, status: 402, code: 'FAILED', error: r.message, orderNumber };
    case 'refunding':
      return { ok: false, status: 409, code: 'REFUNDING', error: 'Your payment arrived after your items were released and they’ve sold out, so we’re refunding it in full. Check your email for details.', orderNumber };
    default:
      return { ok: false, status: 202, code: 'PENDING', error: 'Your payment is still being processed. This page will update shortly.', orderNumber };
  }
}
