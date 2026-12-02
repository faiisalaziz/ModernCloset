import { createHmac, timingSafeEqual } from 'node:crypto';

// Razorpay signatures are HMAC-SHA256 hex digests. Comparisons are timing-safe and reject anything
// that isn't a 64-character hex string before comparing.

const HEX64 = /^[a-f0-9]{64}$/;

function safeEqualHex(expectedHex: string, givenHex: string): boolean {
  if (!HEX64.test(givenHex)) return false;
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(givenHex, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Checkout: HMAC(order_id + "|" + payment_id) with the key secret.
 * `orderId` must be the Razorpay order id WE stored, not the one the browser sent back.
 */
export function checkoutSignatureValid(orderId: string, paymentId: string, signature: string, keySecret: string): boolean {
  if (!orderId || !paymentId || !keySecret) return false;
  const expected = createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqualHex(expected, signature.toLowerCase());
}

/** Webhook: HMAC of the RAW request body (exact bytes, before any JSON parsing) with the webhook secret. */
export function webhookSignatureValid(rawBody: string, signature: string | null, webhookSecret: string): boolean {
  if (!signature || !webhookSecret) return false;
  const expected = createHmac('sha256', webhookSecret).update(rawBody, 'utf8').digest('hex');
  return safeEqualHex(expected, signature.toLowerCase());
}
