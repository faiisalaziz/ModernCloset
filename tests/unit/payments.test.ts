import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { financialYear, formatInvoiceNumber } from '../../src/server/payments/invoice';
import { PaymentConfigError, razorpayConfig, safePayment } from '../../src/server/payments/razorpay';
import { checkoutSignatureValid, webhookSignatureValid } from '../../src/server/payments/signature';

const KEY_SECRET = 'test_key_secret_123456';
const HOOK_SECRET = 'test_webhook_secret_abcdef';
const hmac = (secret: string, msg: string) => createHmac('sha256', secret).update(msg).digest('hex');

describe('checkout signature (order_id|payment_id, key secret)', () => {
  const order = 'order_ABC123456';
  const pay = 'pay_XYZ987654';
  const good = hmac(KEY_SECRET, `${order}|${pay}`);

  it('accepts the signature Razorpay would send', () => {
    expect(checkoutSignatureValid(order, pay, good, KEY_SECRET)).toBe(true);
    expect(checkoutSignatureValid(order, pay, good.toUpperCase(), KEY_SECRET)).toBe(true);
  });

  it('rejects anything else', () => {
    expect(checkoutSignatureValid(order, 'pay_OTHER00000', good, KEY_SECRET)).toBe(false); // another payment
    expect(checkoutSignatureValid('order_OTHER000', pay, good, KEY_SECRET)).toBe(false); // another order
    expect(checkoutSignatureValid(order, pay, hmac('wrong-secret', `${order}|${pay}`), KEY_SECRET)).toBe(false);
    expect(checkoutSignatureValid(order, pay, hmac(KEY_SECRET, `${pay}|${order}`), KEY_SECRET)).toBe(false); // swapped
    expect(checkoutSignatureValid(order, pay, good.slice(0, 63), KEY_SECRET)).toBe(false); // too short
    expect(checkoutSignatureValid(order, pay, `${good}00`, KEY_SECRET)).toBe(false); // too long
    expect(checkoutSignatureValid(order, pay, 'z'.repeat(64), KEY_SECRET)).toBe(false); // not hex
    expect(checkoutSignatureValid(order, pay, '', KEY_SECRET)).toBe(false);
    expect(checkoutSignatureValid(order, pay, good, '')).toBe(false); // no secret configured
  });
});

describe('webhook signature (raw body, webhook secret)', () => {
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', amount: 100 } } } });
  const good = hmac(HOOK_SECRET, body);

  it('accepts the exact raw body', () => {
    expect(webhookSignatureValid(body, good, HOOK_SECRET)).toBe(true);
  });

  it('rejects a changed body, even if it parses to the same JSON', () => {
    expect(webhookSignatureValid(body.replace('100', '1'), good, HOOK_SECRET)).toBe(false);
    expect(webhookSignatureValid(JSON.stringify(JSON.parse(body), null, 2), good, HOOK_SECRET)).toBe(false);
    expect(webhookSignatureValid(`${body} `, good, HOOK_SECRET)).toBe(false);
  });

  it('rejects missing, wrong-key and malformed signatures', () => {
    expect(webhookSignatureValid(body, null, HOOK_SECRET)).toBe(false);
    expect(webhookSignatureValid(body, hmac(KEY_SECRET, body), HOOK_SECRET)).toBe(false);
    expect(webhookSignatureValid(body, 'not-hex', HOOK_SECRET)).toBe(false);
    expect(webhookSignatureValid(body, good, '')).toBe(false);
  });
});

describe('invoice numbers', () => {
  it('uses the Indian financial year (April to March, India time)', () => {
    expect(financialYear(new Date('2026-04-01T00:00:00+05:30'))).toBe('2026-27');
    expect(financialYear(new Date('2027-03-31T23:59:59+05:30'))).toBe('2026-27');
    expect(financialYear(new Date('2026-03-31T18:29:59Z'))).toBe('2025-26'); // 23:59 IST on 31 March
    expect(financialYear(new Date('2026-03-31T18:30:00Z'))).toBe('2026-27'); // 00:00 IST on 1 April
  });

  it('formats within the 16-character GST limit', () => {
    expect(formatInvoiceNumber('MC', '2026-27', 1)).toBe('MC/26-27/000001');
    expect(formatInvoiceNumber('MCL', '2026-27', 42)).toBe('MCL/26-27/000042');
    expect(formatInvoiceNumber('ABCD', '2026-27', 7)).toBe('ABCD2627000007'); // compact when slashes don't fit
    for (const p of ['MC', 'MCL', 'ABCD', 'ABCDEF']) expect(formatInvoiceNumber(p, '2026-27', 999999).length).toBeLessThanOrEqual(16);
    expect(() => formatInvoiceNumber('ABCDEFGHIJ', '2026-27', 1)).toThrow(/too long/);
  });
});

describe('configuration', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('refuses live keys and mismatched public keys', () => {
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_live_abc');
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'x');
    expect(() => razorpayConfig()).toThrow(PaymentConfigError);
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_abc');
    vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_other');
    expect(() => razorpayConfig()).toThrow(/must equal/);
    vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_abc');
    expect(razorpayConfig()).toMatchObject({ keyId: 'rzp_test_abc' });
  });

  it('keeps no card, bank or UPI details from a payment', () => {
    const kept = safePayment({ id: 'pay_1', order_id: 'order_1', amount: 100, currency: 'INR', status: 'captured', card: { last4: '1111' }, vpa: 'me@upi', bank: 'HDFC' } as never);
    expect(Object.keys(kept)).not.toEqual(expect.arrayContaining(['card']));
    expect(JSON.stringify(kept)).not.toMatch(/1111|me@upi|HDFC/);
  });
});
