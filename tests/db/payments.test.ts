import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { db } from '../../src/lib/db';
import type { CreateOrderResponse, QuoteResponse } from '../../src/lib/checkout/types';
import { setEmailService, type EmailMessage } from '../../src/server/email';
import { GatewayError, setGateway, type PaymentGateway, type RzpPayment, type RzpRefund } from '../../src/server/payments/razorpay';

// Razorpay against a fake gateway: creating payments, verify, webhooks (duplicates, out of order,
// unknown orders), amount mismatches, markOrderPaid idempotency, retries, late payments and refunds.

vi.mock('@/auth', () => ({ auth: async () => null }));

const KEY_SECRET = 'test_key_secret_for_payments_suite';
const HOOK_SECRET = 'test_webhook_secret_for_payments_suite';
vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_suite000001');
vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_suite000001');
vi.stubEnv('RAZORPAY_KEY_SECRET', KEY_SECRET);
vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', HOOK_SECRET);

const itemsRoute = await import('../../src/app/api/cart/items/route');
const quoteRoute = await import('../../src/app/api/checkout/quote/route');
const orderRoute = await import('../../src/app/api/checkout/create-order/route');
const payCreateRoute = await import('../../src/app/api/payments/create/route');
const verifyRoute = await import('../../src/app/api/payments/verify/route');
const webhookRoute = await import('../../src/app/api/webhooks/razorpay/route');
const { CART_COOKIE } = await import('../../src/server/cart/cookie');
const { markOrderPaid } = await import('../../src/server/payments/mark-paid');
const { expireUnpaidOrders } = await import('../../src/server/jobs/expire');

const RUN = randomUUID().slice(0, 8);
const tag = `pay-${RUN}`;
const alnum = () => randomUUID().replace(/-/g, '').slice(0, 14);

// ───────── Fake Razorpay ─────────
const fake = {
  orders: new Map<string, { amount: number; receipt: string }>(),
  payments: new Map<string, RzpPayment>(),
  createOrderCalls: 0,
  refundFails: false,
  refunds: [] as RzpRefund[],
};
const fakeGateway: PaymentGateway = {
  async createOrder(i) {
    fake.createOrderCalls++;
    await new Promise((r) => setTimeout(r, 30)); // a little latency, like the real thing
    const id = `order_${alnum()}`;
    fake.orders.set(id, { amount: i.amount, receipt: i.receipt });
    return { id, amount: i.amount, currency: 'INR', receipt: i.receipt, status: 'created' };
  },
  async fetchPayment(id) {
    const p = fake.payments.get(id);
    if (!p) throw new GatewayError('The id provided does not exist', 400);
    return p;
  },
  async fetchOrderPayments(orderId) {
    return [...fake.payments.values()].filter((p) => p.order_id === orderId);
  },
  async capturePayment(id) {
    const p = fake.payments.get(id)!;
    const captured = { ...p, status: 'captured' as const, captured: true };
    fake.payments.set(id, captured);
    return captured;
  },
  async createRefund(paymentId, amount) {
    if (fake.refundFails) throw new GatewayError('Refund failed at bank', 400);
    const r: RzpRefund = { id: `rfnd_${alnum()}`, payment_id: paymentId, amount, status: 'pending' };
    fake.refunds.push(r);
    return r;
  },
};
setGateway(fakeGateway);

const sent: EmailMessage[] = [];
setEmailService({ async send(m) { sent.push(m); } });

/** A payment Razorpay "made" for one of its orders. */
function razorpayPays(razorpayOrderId: string, overrides: Partial<RzpPayment> = {}): RzpPayment {
  const p: RzpPayment = { id: `pay_${alnum()}`, order_id: razorpayOrderId, amount: fake.orders.get(razorpayOrderId)?.amount ?? 0, currency: 'INR', status: 'captured', method: 'upi', captured: true, ...overrides };
  fake.payments.set(p.id, p);
  return p;
}
const checkoutSignature = (orderId: string, paymentId: string, secret = KEY_SECRET) => createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');

// ───────── A shopper placing orders through the real routes ─────────
const PIN = '560001';
let categoryId = '';
let colorId = '';
let sku = 0;
const createdPins: string[] = [];
let oldBusinessState: unknown;

async function variant(stock = 10, price = 105_000) {
  const p = await db.product.create({
    data: { name: `Pay Tee ${++sku}`, slug: `${tag}-${sku}`, categoryId, status: 'PUBLISHED', sizeGuideNote: 'x', variants: { create: { sku: `${tag}-${sku}`, size: 'M', colorId, price, mrp: 200_000, stock } } },
    include: { variants: true },
  });
  return p.variants[0]!;
}

class Shopper {
  cookie: string | null = null;
  ip = `${tag}-${alnum()}`;
  email = `buyer-${alnum()}@${tag}.example.com`;
  req(path: string, body: unknown) {
    const h: Record<string, string> = { host: 'localhost', origin: 'http://localhost', 'x-forwarded-for': this.ip, 'content-type': 'application/json' };
    if (this.cookie) h.cookie = `${CART_COOKIE}=${this.cookie}`;
    return new NextRequest(`http://localhost${path}`, { method: 'POST', headers: h, body: JSON.stringify(body) });
  }
  keep(res: Response) {
    const set = res.headers.get('set-cookie');
    if (set?.startsWith(`${CART_COOKIE}=`)) this.cookie = set.slice(CART_COOKIE.length + 1).split(';')[0]! || null;
  }
  async placeOrder(variantId: string, quantity = 1) {
    this.keep(await itemsRoute.POST(this.req('/api/cart/items', { variantId, quantity })));
    const q = (await (await quoteRoute.POST(this.req('/api/checkout/quote', { pincode: PIN }))).json()) as QuoteResponse;
    if (!q.ok) throw new Error(q.error);
    const r = (await (
      await orderRoute.POST(
        this.req('/api/checkout/create-order', {
          idempotencyKey: randomUUID(),
          quoteFingerprint: q.quote.fingerprint,
          contact: { email: this.email, phone: '9876543210' },
          address: { fullName: 'Asha Rao', phone: '9876543210', line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: PIN },
        }),
      )
    ).json()) as CreateOrderResponse;
    if (!r.ok) throw new Error(`${r.code}: ${r.error}`);
    const token = new URL(r.url, 'http://x').searchParams.get('t');
    const order = await db.order.findUniqueOrThrow({ where: { orderNumber: r.orderNumber } });
    return { orderNumber: r.orderNumber, token, order };
  }
  async startPayment(orderNumber: string, token: string | null) {
    const res = await payCreateRoute.POST(this.req('/api/payments/create', token ? { orderNumber, token } : { orderNumber }));
    return { status: res.status, body: (await res.json()) as { ok: boolean; razorpayOrderId?: string; amount?: number; code?: string; keyId?: string } };
  }
  async verify(body: Record<string, unknown>) {
    const res = await verifyRoute.POST(this.req('/api/payments/verify', body));
    const text = await res.text();
    return { status: res.status, text, body: JSON.parse(text) as { ok: boolean; status?: string; code?: string } };
  }
}

async function webhook(event: string, payload: Record<string, unknown>, opts: { eventId?: string; secret?: string; body?: string } = {}) {
  const body = opts.body ?? JSON.stringify({ entity: 'event', event, payload, created_at: Math.floor(Date.now() / 1000) });
  const signature = createHmac('sha256', opts.secret ?? HOOK_SECRET).update(body).digest('hex');
  const res = await webhookRoute.POST(
    new NextRequest('http://localhost/api/webhooks/razorpay', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature, 'x-razorpay-event-id': opts.eventId ?? `evt_${tag}_${alnum()}` },
      body,
    }),
  );
  return { status: res.status, body: (await res.json()) as { ok: boolean; note?: string } };
}

const orderNow = (id: string) => db.order.findUniqueOrThrow({ where: { id }, include: { payments: true, invoice: true, statusHistory: { orderBy: { createdAt: 'asc' } }, refunds: true } });
const stockOf = (id: string) => db.productVariant.findUniqueOrThrow({ where: { id }, select: { stock: true, reservedStock: true } });

/** Places an order and starts a payment for it. */
async function pendingPayment(stock = 10, quantity = 1) {
  const v = await variant(stock);
  const s = new Shopper();
  const o = await s.placeOrder(v.id, quantity);
  const start = await s.startPayment(o.orderNumber, o.token);
  expect(start.body.ok).toBe(true);
  return { v, s, ...o, razorpayOrderId: start.body.razorpayOrderId! };
}

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `Pay ${RUN}`, slug: `${tag}-cat` } })).id;
  colorId = (await db.color.create({ data: { name: `PayNavy${RUN}`, hex: '#1f2a44' } })).id;
  if (!(await db.serviceablePincode.findUnique({ where: { pincode: PIN } }))) {
    await db.serviceablePincode.create({ data: { pincode: PIN, city: `T${tag}`, state: 'Karnataka' } });
    createdPins.push(PIN);
  }
  oldBusinessState = (await db.setting.findUnique({ where: { key: 'business.state' } }))?.value;
  await db.setting.upsert({ where: { key: 'business.state' }, create: { key: 'business.state', value: 'Karnataka' }, update: { value: 'Karnataka' } });
});

beforeEach(() => {
  fake.refundFails = false;
});

afterAll(async () => {
  setGateway(null);
  const orders = await db.order.findMany({ where: { items: { some: { sku: { startsWith: tag } } } }, select: { id: true } });
  const ids = orders.map((o) => o.id);
  await db.paymentIssue.deleteMany({ where: { OR: [{ orderId: { in: ids } }, { razorpayPaymentId: { in: [...fake.payments.keys()] } }, { message: { contains: tag } }] } });
  await db.refund.deleteMany({ where: { orderId: { in: ids } } });
  await db.payment.deleteMany({ where: { orderId: { in: ids } } });
  await db.invoice.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderStatusHistory.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: ids } } });
  await db.order.deleteMany({ where: { id: { in: ids } } });
  await db.webhookEvent.deleteMany({ where: { eventId: { contains: tag } } });
  const products = await db.product.findMany({ where: { slug: { startsWith: tag } }, select: { id: true } });
  await db.stockMovement.deleteMany({ where: { variant: { productId: { in: products.map((p) => p.id) } } } });
  await db.cartItem.deleteMany({ where: { variant: { productId: { in: products.map((p) => p.id) } } } });
  await db.product.deleteMany({ where: { id: { in: products.map((p) => p.id) } } });
  await db.category.deleteMany({ where: { id: categoryId } });
  await db.color.deleteMany({ where: { id: colorId } });
  await db.serviceablePincode.deleteMany({ where: { pincode: { in: createdPins } } });
  if (oldBusinessState === undefined) await db.setting.deleteMany({ where: { key: 'business.state' } });
  else await db.setting.update({ where: { key: 'business.state' }, data: { value: oldBusinessState as never } });
  await db.rateLimit.deleteMany({ where: { key: { contains: tag } } });
  await db.$disconnect();
  vi.unstubAllEnvs();
});

describe('creating a payment', () => {
  it('creates one Razorpay order for the grand total and reuses it on retry', async () => {
    const v = await variant();
    const s = new Shopper();
    const o = await s.placeOrder(v.id, 2);
    const before = fake.createOrderCalls;
    const a = await s.startPayment(o.orderNumber, o.token);
    const b = await s.startPayment(o.orderNumber, o.token);
    expect(a.body).toMatchObject({ ok: true, amount: o.order.grandTotal, keyId: 'rzp_test_suite000001' });
    expect(b.body.razorpayOrderId).toBe(a.body.razorpayOrderId);
    expect(fake.createOrderCalls - before).toBe(1);
    expect(fake.orders.get(a.body.razorpayOrderId!)).toEqual({ amount: o.order.grandTotal, receipt: o.orderNumber });
    expect(await db.payment.findMany({ where: { orderId: o.order.id }, select: { status: true, amount: true } })).toEqual([{ status: 'CREATED', amount: o.order.grandTotal }]);
  });

  it('two clicks at once never create two Razorpay orders', async () => {
    const v = await variant();
    const s = new Shopper();
    const o = await s.placeOrder(v.id);
    const before = fake.createOrderCalls;
    const results = await Promise.all([s.startPayment(o.orderNumber, o.token), s.startPayment(o.orderNumber, o.token)]);
    expect(fake.createOrderCalls - before).toBe(1);
    // The second click either waits ("BUSY") or reuses the first one's Razorpay order.
    const ids = new Set(results.filter((r) => r.body.ok).map((r) => r.body.razorpayOrderId));
    expect(ids.size).toBe(1);
    for (const r of results) if (!r.body.ok) expect(r.body.code).toBe('BUSY');
  });

  it('refuses strangers and already-paid orders', async () => {
    const { s, orderNumber, token, order, razorpayOrderId } = await pendingPayment();
    expect((await new Shopper().startPayment(orderNumber, null)).status).toBe(404); // no link, not the owner
    expect((await new Shopper().startPayment(orderNumber, 'x'.repeat(43))).status).toBe(404); // wrong link
    const p = razorpayPays(razorpayOrderId);
    const row = await db.payment.findFirstOrThrow({ where: { razorpayOrderId } });
    await markOrderPaid(order.id, row.id, p);
    expect(await s.startPayment(orderNumber, token)).toMatchObject({ status: 409, body: { code: 'NOT_PAYABLE' } });
  });

  it('an expired order can’t start a payment', async () => {
    const v = await variant();
    const s = new Shopper();
    const o = await s.placeOrder(v.id);
    await db.order.update({ where: { id: o.order.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await s.startPayment(o.orderNumber, o.token)).toMatchObject({ status: 410, body: { code: 'EXPIRED' } });
  });
});

describe('verify (browser callback)', () => {
  it('a valid signature + a captured payment for the right amount marks the order paid', async () => {
    const { v, s, order, razorpayOrderId } = await pendingPayment(10, 2);
    const p = razorpayPays(razorpayOrderId);
    const r = await s.verify({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: p.id, razorpay_signature: checkoutSignature(razorpayOrderId, p.id) });
    expect(r).toMatchObject({ status: 200, body: { ok: true, status: 'paid' } });
    expect(r.text).not.toContain(KEY_SECRET);

    const o = await orderNow(order.id);
    expect(o.status).toBe('PAID');
    expect(o.paidAt).not.toBeNull();
    expect(o.payments[0]).toMatchObject({ status: 'CAPTURED', razorpayPaymentId: p.id, method: 'upi' });
    expect(o.invoice?.invoiceNumber).toMatch(/^MC\/\d{2}-\d{2}\/\d{6}$/);
    expect(o.statusHistory.map((h) => h.toStatus)).toEqual(['PENDING', 'PAID']);
    expect(await stockOf(v.id)).toEqual({ stock: 8, reservedStock: 0 });
    const moves = await db.stockMovement.findMany({ where: { refId: order.id }, orderBy: { createdAt: 'asc' } });
    expect(moves.map((m) => [m.reason, m.change])).toEqual([
      ['RESERVE', 2],
      ['SALE', -2],
    ]);
    expect(await db.cartItem.count({ where: { variantId: v.id } })).toBe(0); // bought lines left the bag
    expect(sent.some((m) => m.to === s.email && m.subject.includes('confirmed'))).toBe(true);
  });

  it('rejects invalid signatures and never marks paid', async () => {
    const { s, order, razorpayOrderId } = await pendingPayment();
    const p = razorpayPays(razorpayOrderId);
    for (const sig of [checkoutSignature(razorpayOrderId, p.id, 'wrong-secret'), checkoutSignature(razorpayOrderId, 'pay_OTHER1234567'), 'a'.repeat(64)]) {
      expect((await s.verify({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: p.id, razorpay_signature: sig })).body).toMatchObject({ ok: false, code: 'BAD_SIGNATURE' });
    }
    expect((await s.verify({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: p.id })).status).toBe(400);
    expect((await s.verify({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: p.id, razorpay_signature: checkoutSignature(razorpayOrderId, p.id), amount: 1 })).status).toBe(400);
    expect((await orderNow(order.id)).status).toBe('PENDING');
  });

  it('a signature for an order that isn’t ours is rejected', async () => {
    const s = new Shopper();
    const r = await s.verify({ razorpay_order_id: 'order_NOTOURS12345', razorpay_payment_id: 'pay_NOTOURS12345', razorpay_signature: checkoutSignature('order_NOTOURS12345', 'pay_NOTOURS12345') });
    expect(r.body).toMatchObject({ ok: false, code: 'BAD_SIGNATURE' });
  });

  it('amount mismatch: never marked paid, flagged for review', async () => {
    const { s, order, razorpayOrderId } = await pendingPayment();
    const p = razorpayPays(razorpayOrderId, { amount: 100 }); // ₹1 instead of the total
    const r = await s.verify({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: p.id, razorpay_signature: checkoutSignature(razorpayOrderId, p.id) });
    expect(r.body).toMatchObject({ ok: false, code: 'MISMATCH' });
    expect((await orderNow(order.id)).status).toBe('PENDING');
    expect(await db.paymentIssue.findFirst({ where: { razorpayPaymentId: p.id } })).toMatchObject({ kind: 'AMOUNT_MISMATCH', expectedAmount: order.grandTotal, receivedAmount: 100 });
  });

  it('a payment from a different Razorpay order is a mismatch too', async () => {
    const a = await pendingPayment();
    const b = await pendingPayment();
    const p = razorpayPays(b.razorpayOrderId); // paid for B
    const r = await a.s.verify({ razorpay_order_id: a.razorpayOrderId, razorpay_payment_id: p.id, razorpay_signature: checkoutSignature(a.razorpayOrderId, p.id) });
    expect(r.body).toMatchObject({ ok: false, code: 'MISMATCH' });
    expect((await orderNow(a.order.id)).status).toBe('PENDING');
  });
});

describe('markOrderPaid', () => {
  it('is safe to call twice, even at the same time: one sale, one invoice, one history row', async () => {
    const { v, order, razorpayOrderId } = await pendingPayment(5, 2);
    const p = razorpayPays(razorpayOrderId);
    const row = await db.payment.findFirstOrThrow({ where: { razorpayOrderId } });
    const results = await Promise.all([markOrderPaid(order.id, row.id, p), markOrderPaid(order.id, row.id, p)]);
    const again = await markOrderPaid(order.id, row.id, p);
    expect(results.map((r) => r.result).sort()).toEqual(['alreadyPaid', 'paid']);
    expect(again.result).toBe('alreadyPaid');
    expect(await stockOf(v.id)).toEqual({ stock: 3, reservedStock: 0 });
    expect(await db.stockMovement.count({ where: { refId: order.id, reason: 'SALE' } })).toBe(1);
    expect(await db.invoice.count({ where: { orderId: order.id } })).toBe(1);
    expect((await orderNow(order.id)).statusHistory.filter((h) => h.toStatus === 'PAID')).toHaveLength(1);
  });

  it('invoice numbers are sequential with no repeats', async () => {
    const nums: number[] = [];
    for (let i = 0; i < 3; i++) {
      const { order, razorpayOrderId } = await pendingPayment();
      const p = razorpayPays(razorpayOrderId);
      const row = await db.payment.findFirstOrThrow({ where: { razorpayOrderId } });
      await markOrderPaid(order.id, row.id, p);
      nums.push(Number((await db.invoice.findUniqueOrThrow({ where: { orderId: order.id } })).invoiceNumber.split('/').pop()));
    }
    expect(nums[1]! - nums[0]!).toBe(1);
    expect(nums[2]! - nums[1]!).toBe(1);
  });
});

describe('webhooks', () => {
  it('rejects a bad signature with 400', async () => {
    const r = await webhook('payment.captured', { payment: { entity: { id: 'pay_x' } } }, { secret: 'wrong' });
    expect(r.status).toBe(400);
  });

  it('payment.captured marks the order paid; a duplicate event does nothing', async () => {
    const { order, razorpayOrderId } = await pendingPayment();
    const p = razorpayPays(razorpayOrderId);
    const eventId = `evt_${tag}_dup`;
    expect(await webhook('payment.captured', { payment: { entity: p } }, { eventId })).toMatchObject({ status: 200, body: { note: 'paid' } });
    expect(await webhook('payment.captured', { payment: { entity: p } }, { eventId })).toMatchObject({ status: 200, body: { note: 'duplicate' } });
    expect((await orderNow(order.id)).status).toBe('PAID');
    expect(await db.stockMovement.count({ where: { refId: order.id, reason: 'SALE' } })).toBe(1);
  });

  it('the same event delivered several times at once is processed once', async () => {
    const { order, razorpayOrderId } = await pendingPayment();
    const p = razorpayPays(razorpayOrderId);
    const eventId = `evt_${tag}_par`;
    const results = await Promise.all([1, 2, 3].map(() => webhook('payment.captured', { payment: { entity: p } }, { eventId })));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect((await orderNow(order.id)).status).toBe('PAID');
    expect(await db.stockMovement.count({ where: { refId: order.id, reason: 'SALE' } })).toBe(1);
    expect(await db.invoice.count({ where: { orderId: order.id } })).toBe(1);
    expect(await db.orderStatusHistory.count({ where: { orderId: order.id, toStatus: 'PAID' } })).toBe(1);
  });

  it('refuses an oversized body before reading it', async () => {
    const res = await webhookRoute.POST(
      new NextRequest('http://localhost/api/webhooks/razorpay', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(10 * 1024 * 1024) }, body: '{}' }),
    );
    expect(res.status).toBe(413);
  });

  it('out of order: webhook first, then the browser verify, then a stale "failed" event', async () => {
    const { s, order, razorpayOrderId } = await pendingPayment();
    const p = razorpayPays(razorpayOrderId);
    await webhook('order.paid', { payment: { entity: p }, order: { entity: { id: razorpayOrderId } } });
    const v = await s.verify({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: p.id, razorpay_signature: checkoutSignature(razorpayOrderId, p.id) });
    expect(v.body).toMatchObject({ ok: true, status: 'alreadyPaid' });
    await webhook('payment.failed', { payment: { entity: { ...p, status: 'failed', error_description: 'late failure' } } });
    const o = await orderNow(order.id);
    expect(o.status).toBe('PAID');
    expect(o.payments[0]).toMatchObject({ status: 'CAPTURED', errorDescription: null });
  });

  it('an unknown Razorpay order is flagged, not paid, and acknowledged with 200', async () => {
    const p: RzpPayment = { id: `pay_${alnum()}`, order_id: `order_${alnum()}`, amount: 5000, currency: 'INR', status: 'captured' };
    fake.payments.set(p.id, p);
    expect(await webhook('payment.captured', { payment: { entity: p } })).toMatchObject({ status: 200, body: { note: 'unknown order' } });
    expect(await db.paymentIssue.findFirst({ where: { razorpayPaymentId: p.id } })).toMatchObject({ kind: 'UNKNOWN_ORDER', receivedAmount: 5000 });
  });

  it('an amount mismatch arriving by webhook is flagged too', async () => {
    const { order, razorpayOrderId } = await pendingPayment();
    const p = razorpayPays(razorpayOrderId, { amount: order.grandTotal + 1 });
    await webhook('payment.captured', { payment: { entity: p } });
    expect((await orderNow(order.id)).status).toBe('PENDING');
    expect(await db.paymentIssue.count({ where: { razorpayPaymentId: p.id, kind: 'AMOUNT_MISMATCH' } })).toBe(1);
  });
});

describe('failed payments and retry', () => {
  it('records the failure, keeps the order PENDING, and a retry reuses the Razorpay order', async () => {
    const { s, order, orderNumber, token, razorpayOrderId } = await pendingPayment();
    const failed = razorpayPays(razorpayOrderId, { status: 'failed', captured: false, error_code: 'BAD_REQUEST_ERROR', error_description: 'Payment declined by the bank', error_source: 'bank' });
    await webhook('payment.failed', { payment: { entity: failed } });
    let o = await orderNow(order.id);
    expect(o.status).toBe('PENDING');
    expect(o.payments[0]).toMatchObject({ status: 'FAILED', errorDescription: 'Payment declined by the bank', errorSource: 'bank' });

    const retry = await s.startPayment(orderNumber, token);
    expect(retry.body.razorpayOrderId).toBe(razorpayOrderId);
    const ok = razorpayPays(razorpayOrderId);
    await s.verify({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: ok.id, razorpay_signature: checkoutSignature(razorpayOrderId, ok.id) });
    o = await orderNow(order.id);
    expect(o.status).toBe('PAID');
    expect(o.payments[0]).toMatchObject({ status: 'CAPTURED', razorpayPaymentId: ok.id, errorDescription: null });
  });

  it('an authorized (not yet captured) payment is captured by us first', async () => {
    const { s, order, razorpayOrderId } = await pendingPayment();
    const p = razorpayPays(razorpayOrderId, { status: 'authorized', captured: false });
    await s.verify({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: p.id, razorpay_signature: checkoutSignature(razorpayOrderId, p.id) });
    expect((await orderNow(order.id)).status).toBe('PAID');
  });
});

describe('late payments', () => {
  it('captured after expiry with stock still free: re-reserved and paid', async () => {
    const { v, order, razorpayOrderId } = await pendingPayment(5, 2);
    await db.order.update({ where: { id: order.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expireUnpaidOrders();
    expect(await stockOf(v.id)).toEqual({ stock: 5, reservedStock: 0 });
    expect((await orderNow(order.id)).status).toBe('CANCELLED');

    const p = razorpayPays(razorpayOrderId);
    expect(await webhook('payment.captured', { payment: { entity: p } })).toMatchObject({ body: { note: 'latePaid' } });
    const o = await orderNow(order.id);
    expect(o.status).toBe('PAID');
    expect(o.statusHistory.at(-1)?.note).toMatch(/after the reservation expired/);
    expect(o.invoice).not.toBeNull();
    expect(await stockOf(v.id)).toEqual({ stock: 3, reservedStock: 0 });
  });

  it('captured after expiry with the stock gone: full refund, customer told, order refunded when Razorpay confirms', async () => {
    const { v, s, order, razorpayOrderId } = await pendingPayment(1);
    await db.order.update({ where: { id: order.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expireUnpaidOrders();
    await db.productVariant.update({ where: { id: v.id }, data: { reservedStock: 1 } }); // someone else took the last one

    const p = razorpayPays(razorpayOrderId);
    const r = await s.verify({ razorpay_order_id: razorpayOrderId, razorpay_payment_id: p.id, razorpay_signature: checkoutSignature(razorpayOrderId, p.id) });
    expect(r.body).toMatchObject({ ok: false, code: 'REFUNDING' });
    let o = await orderNow(order.id);
    expect(o.status).toBe('CANCELLED');
    expect(o.payments[0]?.status).toBe('CAPTURED');
    expect(o.refunds).toHaveLength(1);
    expect(o.refunds[0]).toMatchObject({ amount: o.grandTotal, status: 'PENDING' });
    expect(await stockOf(v.id)).toEqual({ stock: 1, reservedStock: 1 }); // untouched
    expect(await db.paymentIssue.count({ where: { razorpayPaymentId: p.id, kind: 'LATE_PAYMENT_REFUNDED' } })).toBe(1);
    expect(sent.some((m) => m.to === s.email && m.subject.startsWith('Refund'))).toBe(true);

    // The webhook for the same capture must not start a second refund.
    await webhook('payment.captured', { payment: { entity: p } });
    expect(await db.refund.count({ where: { orderId: order.id } })).toBe(1);

    const refund = fake.refunds.find((x) => x.payment_id === p.id)!;
    await webhook('refund.processed', { refund: { entity: { ...refund, status: 'processed' } } });
    o = await orderNow(order.id);
    expect(o.refunds[0]?.status).toBe('PROCESSED');
    expect(o.payments[0]?.status).toBe('REFUNDED');
    expect(o.status).toBe('REFUNDED');
    await db.productVariant.update({ where: { id: v.id }, data: { reservedStock: 0 } });
  });

  it('a refund that fails is flagged for the admin', async () => {
    const { v, order, razorpayOrderId } = await pendingPayment(1);
    await db.order.update({ where: { id: order.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expireUnpaidOrders();
    await db.productVariant.update({ where: { id: v.id }, data: { stock: 0 } });
    fake.refundFails = true;
    const p = razorpayPays(razorpayOrderId);
    await webhook('payment.captured', { payment: { entity: p } });
    const o = await orderNow(order.id);
    expect(o.refunds[0]?.status).toBe('FAILED');
    expect(await db.paymentIssue.count({ where: { razorpayPaymentId: p.id, kind: 'REFUND_FAILED' } })).toBe(1);
  });

  it('a refund.processed that arrives before our refund call saved its id still matches', async () => {
    const { v, order, razorpayOrderId } = await pendingPayment(1);
    await db.order.update({ where: { id: order.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expireUnpaidOrders();
    await db.productVariant.update({ where: { id: v.id }, data: { stock: 0 } });
    const p = razorpayPays(razorpayOrderId);
    const row = await db.payment.findFirstOrThrow({ where: { razorpayOrderId } });
    await markOrderPaid(order.id, row.id, p);
    const refund = await db.refund.findFirstOrThrow({ where: { orderId: order.id } });
    await db.refund.update({ where: { id: refund.id }, data: { razorpayRefundId: null } }); // as if not saved yet
    const rz = fake.refunds.find((x) => x.payment_id === p.id)!;
    await webhook('refund.processed', { refund: { entity: { ...rz, status: 'processed' } } });
    expect(await db.refund.count({ where: { orderId: order.id } })).toBe(1);
    expect((await db.refund.findFirstOrThrow({ where: { orderId: order.id } })).status).toBe('PROCESSED');
  });
});
