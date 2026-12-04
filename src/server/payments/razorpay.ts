// Razorpay, TEST MODE ONLY. A small fetch wrapper (no SDK) around the four calls we use.
// Secrets come from .env and are never logged or sent to the browser; only
// NEXT_PUBLIC_RAZORPAY_KEY_ID (the public key id) is meant for the browser.

const REAL_API = 'https://api.razorpay.com/v1';

/**
 * Razorpay API address. RAZORPAY_API_URL points it at the end-to-end tests' fake Razorpay; it is ignored
 * unless APP_ENV is unset (local/CI), and a deployed server refuses to start with it set (src/lib/env.ts).
 */
export function razorpayApiBase(env: Record<string, string | undefined> = process.env): string {
  return env.RAZORPAY_API_URL && !env.APP_ENV ? env.RAZORPAY_API_URL.replace(/\/$/, '') : REAL_API;
}
const TIMEOUT_MS = 15_000;

export type RazorpayConfig = { keyId: string; keySecret: string; webhookSecret: string };

export class PaymentConfigError extends Error {}

/**
 * True only when live payments are deliberately switched on for the real shop: PAYMENTS_MODE=live AND
 * APP_ENV=production AND a production build. Staging, previews and laptops can never take real money.
 */
export function livePaymentsAllowed(env: Record<string, string | undefined> = process.env): boolean {
  return env.PAYMENTS_MODE === 'live' && env.APP_ENV === 'production' && env.NODE_ENV === 'production';
}

/** Reads and checks the Razorpay settings. Test keys always; live keys only when livePaymentsAllowed(). */
export function razorpayConfig(): RazorpayConfig {
  const keyId = process.env.RAZORPAY_KEY_ID ?? '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET ?? '';
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET ?? '';
  const publicKeyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? '';
  if (!keyId || !keySecret) throw new PaymentConfigError('Razorpay is not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).');
  const live = livePaymentsAllowed();
  if (live && !keyId.startsWith('rzp_live_')) throw new PaymentConfigError('PAYMENTS_MODE=live needs live Razorpay keys (rzp_live_…).');
  if (!live && !keyId.startsWith('rzp_test_')) {
    throw new PaymentConfigError('Live Razorpay keys are only allowed with PAYMENTS_MODE=live on production (APP_ENV=production). Use test keys (rzp_test_…) here.');
  }
  if (publicKeyId && publicKeyId !== keyId) throw new PaymentConfigError('NEXT_PUBLIC_RAZORPAY_KEY_ID must equal RAZORPAY_KEY_ID.');
  return { keyId, keySecret, webhookSecret };
}

export function paymentsConfigured(): boolean {
  try {
    razorpayConfig();
    return true;
  } catch {
    return false;
  }
}

// ───────── What Razorpay sends back (only the fields we use) ─────────

export type RzpOrder = { id: string; amount: number; currency: string; receipt: string | null; status: string };

export type RzpPayment = {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  method?: string | null;
  captured?: boolean;
  email?: string | null;
  contact?: string | null;
  error_code?: string | null;
  error_description?: string | null;
  error_source?: string | null;
  error_reason?: string | null;
  created_at?: number;
};

export type RzpRefund = { id: string; payment_id: string; amount: number; currency?: string; status: 'pending' | 'processed' | 'failed' };

export class GatewayError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

export interface PaymentGateway {
  createOrder(input: { amount: number; currency: 'INR'; receipt: string; notes: Record<string, string> }): Promise<RzpOrder>;
  fetchPayment(paymentId: string): Promise<RzpPayment>;
  /** Every payment attempt made against a Razorpay order (used by the background jobs). */
  fetchOrderPayments(razorpayOrderId: string): Promise<RzpPayment[]>;
  capturePayment(paymentId: string, amount: number): Promise<RzpPayment>;
  createRefund(paymentId: string, amount: number, notes: Record<string, string>): Promise<RzpRefund>;
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const { keyId, keySecret } = razorpayConfig();
  let res: Response;
  try {
    res = await fetch(`${razorpayApiBase()}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    throw new GatewayError('Could not reach Razorpay.', 503);
  }
  const data = (await res.json().catch(() => null)) as { error?: { code?: string; description?: string } } | null;
  if (!res.ok) {
    // Razorpay's error text never contains our secret; still, only the code and description are kept.
    throw new GatewayError(data?.error?.description ?? `Razorpay error ${res.status}`, res.status, data?.error?.code);
  }
  return data as T;
}

const httpGateway: PaymentGateway = {
  createOrder: (input) => call<RzpOrder>('POST', '/orders', input),
  fetchPayment: (id) => call<RzpPayment>('GET', `/payments/${encodeURIComponent(id)}`),
  fetchOrderPayments: async (id) => (await call<{ items: RzpPayment[] }>('GET', `/orders/${encodeURIComponent(id)}/payments`)).items ?? [],
  capturePayment: (id, amount) => call<RzpPayment>('POST', `/payments/${encodeURIComponent(id)}/capture`, { amount, currency: 'INR' }),
  createRefund: (id, amount, notes) => call<RzpRefund>('POST', `/payments/${encodeURIComponent(id)}/refund`, { amount, notes, speed: 'normal' }),
};

let current: PaymentGateway = httpGateway;

export function gateway(): PaymentGateway {
  return current;
}

/** Tests swap in a fake gateway. */
export function setGateway(g: PaymentGateway | null) {
  current = g ?? httpGateway;
}

/** What we keep of a payment: no card numbers, bank accounts, VPAs or tokens. */
export function safePayment(p: RzpPayment): Record<string, unknown> {
  return {
    id: p.id,
    order_id: p.order_id,
    amount: p.amount,
    currency: p.currency,
    status: p.status,
    method: p.method ?? null,
    captured: p.captured ?? null,
    error_code: p.error_code ?? null,
    error_description: p.error_description ?? null,
    error_source: p.error_source ?? null,
    error_reason: p.error_reason ?? null,
    created_at: p.created_at ?? null,
  };
}
