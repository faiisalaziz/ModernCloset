import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import { NextRequest } from 'next/server';
import { db } from '../../src/lib/db';
import type { CreateOrderResponse, QuoteResponse } from '../../src/lib/checkout/types';
import { setEmailService } from '../../src/server/email';
import { GatewayError, setGateway, type PaymentGateway, type RzpPayment } from '../../src/server/payments/razorpay';
import { cleanup, createUser } from '../auth/helpers';

// Background jobs: expiry (exactly once, overlapping runs, asking Razorpay first), reconciliation,
// housekeeping, the run log, the CRON_SECRET check and the ADMIN-only "Run now".

let session: Session | null = null;
vi.mock('@/auth', () => ({ auth: async () => session }));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (fn: () => unknown) => fn }));

const CRON_SECRET = 'cron-secret-for-the-jobs-suite-0123';
vi.stubEnv('CRON_SECRET', CRON_SECRET);
vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_jobs00000001');
vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_jobs00000001');
vi.stubEnv('RAZORPAY_KEY_SECRET', 'jobs_key_secret');
vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'jobs_webhook_secret');

const itemsRoute = await import('../../src/app/api/cart/items/route');
const quoteRoute = await import('../../src/app/api/checkout/quote/route');
const orderRoute = await import('../../src/app/api/checkout/create-order/route');
const expireRoute = await import('../../src/app/api/cron/expire-orders/route');
const { CART_COOKIE } = await import('../../src/server/cart/cookie');
const { expireUnpaidOrders } = await import('../../src/server/jobs/expire');
const { reconcilePayments } = await import('../../src/server/jobs/reconcile');
const { housekeeping } = await import('../../src/server/jobs/housekeeping');
const { runJob } = await import('../../src/server/jobs/run');
const { markOrderPaid } = await import('../../src/server/payments/mark-paid');
const { runJobNowAction } = await import('../../src/app/admin/jobs/actions');

const RUN = randomUUID().slice(0, 8);
const tag = `job-${RUN}`;
const alnum = () => randomUUID().replace(/-/g, '').slice(0, 14);
const PIN = '560001';

// ───────── Fake Razorpay ─────────
const fake = { payments: new Map<string, RzpPayment>(), down: false };
const fakeGateway: PaymentGateway = {
  async createOrder(i) {
    return { id: `order_${alnum()}`, amount: i.amount, currency: 'INR', receipt: i.receipt, status: 'created' };
  },
  async fetchPayment(id) {
    if (fake.down) throw new GatewayError('down', 503);
    const p = fake.payments.get(id);
    if (!p) throw new GatewayError('not found', 400);
    return p;
  },
  async fetchOrderPayments(orderId) {
    if (fake.down) throw new GatewayError('down', 503);
    return [...fake.payments.values()].filter((p) => p.order_id === orderId);
  },
  async capturePayment(id) {
    return fake.payments.get(id)!;
  },
  async createRefund(paymentId, amount) {
    return { id: `rfnd_${alnum()}`, payment_id: paymentId, amount, status: 'pending' };
  },
};
setGateway(fakeGateway);
setEmailService({ async send() {} });

let categoryId = '';
let colorId = '';
let sku = 0;
const createdPins: string[] = [];
let oldBusinessState: unknown;

async function variant(stock = 10) {
  const p = await db.product.create({
    data: { name: `Job Tee ${++sku}`, slug: `${tag}-${sku}`, categoryId, status: 'PUBLISHED', sizeGuideNote: 'x', variants: { create: { sku: `${tag}-${sku}`, size: 'M', colorId, price: 105_000, mrp: 200_000, stock } } },
    include: { variants: true },
  });
  return p.variants[0]!;
}

/** Places a PENDING order for `quantity` of the variant through the real routes. */
async function placeOrder(variantId: string, quantity = 1) {
  let cookie: string | null = null;
  const ip = `${tag}-${alnum()}`;
  const req = (path: string, body: unknown) => {
    const h: Record<string, string> = { host: 'localhost', origin: 'http://localhost', 'x-forwarded-for': ip, 'content-type': 'application/json' };
    if (cookie) h.cookie = `${CART_COOKIE}=${cookie}`;
    return new NextRequest(`http://localhost${path}`, { method: 'POST', headers: h, body: JSON.stringify(body) });
  };
  const res = await itemsRoute.POST(req('/api/cart/items', { variantId, quantity }));
  cookie = res.headers.get('set-cookie')?.split(';')[0]?.split('=')[1] ?? null;
  const q = (await (await quoteRoute.POST(req('/api/checkout/quote', { pincode: PIN }))).json()) as QuoteResponse;
  if (!q.ok) throw new Error(q.error);
  const r = (await (
    await orderRoute.POST(
      req('/api/checkout/create-order', {
        idempotencyKey: randomUUID(),
        quoteFingerprint: q.quote.fingerprint,
        contact: { email: `b-${alnum()}@${tag}.example.com`, phone: '9876543210' },
        address: { fullName: 'Asha', phone: '9876543210', line1: '1 Road', city: 'Bengaluru', state: 'Karnataka', pincode: PIN },
      }),
    )
  ).json()) as CreateOrderResponse;
  if (!r.ok) throw new Error(r.error);
  return db.order.findUniqueOrThrow({ where: { orderNumber: r.orderNumber } });
}

const expireNow = (orderId: string, msAgo = 1000) => db.order.update({ where: { id: orderId }, data: { expiresAt: new Date(Date.now() - msAgo) } });
const stockOf = (id: string) => db.productVariant.findUniqueOrThrow({ where: { id }, select: { stock: true, reservedStock: true } });

/** A Razorpay order + Payment row for the order, as if the customer had clicked Pay. */
async function withRazorpayOrder(order: { id: string; grandTotal: number }) {
  const razorpayOrderId = `order_${alnum()}`;
  await db.payment.create({ data: { orderId: order.id, amount: order.grandTotal, razorpayOrderId } });
  return razorpayOrderId;
}
function razorpayPays(razorpayOrderId: string, amount: number, status: RzpPayment['status'] = 'captured') {
  const p: RzpPayment = { id: `pay_${alnum()}`, order_id: razorpayOrderId, amount, currency: 'INR', status, method: 'upi' };
  fake.payments.set(p.id, p);
  return p;
}

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `Job ${RUN}`, slug: `${tag}-cat` } })).id;
  colorId = (await db.color.create({ data: { name: `JobNavy${RUN}`, hex: '#1f2a44' } })).id;
  if (!(await db.serviceablePincode.findUnique({ where: { pincode: PIN } }))) {
    await db.serviceablePincode.create({ data: { pincode: PIN, city: `T${tag}`, state: 'Karnataka' } });
    createdPins.push(PIN);
  }
  oldBusinessState = (await db.setting.findUnique({ where: { key: 'business.state' } }))?.value;
  await db.setting.upsert({ where: { key: 'business.state' }, create: { key: 'business.state', value: 'Karnataka' }, update: { value: 'Karnataka' } });
});

beforeEach(() => {
  fake.down = false;
  session = null;
});

afterAll(async () => {
  setGateway(null);
  const orders = await db.order.findMany({ where: { items: { some: { sku: { startsWith: tag } } } }, select: { id: true } });
  const ids = orders.map((o) => o.id);
  await db.paymentIssue.deleteMany({ where: { orderId: { in: ids } } });
  await db.refund.deleteMany({ where: { orderId: { in: ids } } });
  await db.payment.deleteMany({ where: { orderId: { in: ids } } });
  await db.invoice.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderStatusHistory.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: ids } } });
  await db.order.deleteMany({ where: { id: { in: ids } } });
  const products = await db.product.findMany({ where: { slug: { startsWith: tag } }, select: { id: true } });
  await db.stockMovement.deleteMany({ where: { variant: { productId: { in: products.map((p) => p.id) } } } });
  await db.cartItem.deleteMany({ where: { variant: { productId: { in: products.map((p) => p.id) } } } });
  await db.product.deleteMany({ where: { id: { in: products.map((p) => p.id) } } });
  await db.category.deleteMany({ where: { id: categoryId } });
  await db.color.deleteMany({ where: { id: colorId } });
  await db.serviceablePincode.deleteMany({ where: { pincode: { in: createdPins } } });
  if (oldBusinessState === undefined) await db.setting.deleteMany({ where: { key: 'business.state' } });
  else await db.setting.update({ where: { key: 'business.state' }, data: { value: oldBusinessState as never } });
  await db.webhookEvent.deleteMany({ where: { eventId: { contains: tag } } });
  await db.cart.deleteMany({ where: { sessionId: { startsWith: tag } } });
  await db.rateLimit.deleteMany({ where: { key: { contains: tag } } });
  await cleanup();
  vi.unstubAllEnvs();
});

describe('expire unpaid orders', () => {
  it('releases stock exactly once, with a RELEASE movement and one history row', async () => {
    const v = await variant(5);
    const o = await placeOrder(v.id, 2);
    expect(await stockOf(v.id)).toEqual({ stock: 5, reservedStock: 2 });
    await expireNow(o.id);

    const first = await expireUnpaidOrders();
    const second = await expireUnpaidOrders();
    expect(first.expired).toBeGreaterThanOrEqual(1);
    expect(await stockOf(v.id)).toEqual({ stock: 5, reservedStock: 0 });
    expect(await db.stockMovement.count({ where: { refId: o.id, reason: 'RELEASE' } })).toBe(1);
    const order = await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { statusHistory: true } });
    expect(order.status).toBe('CANCELLED');
    expect(order.statusHistory.filter((h) => h.toStatus === 'CANCELLED')).toHaveLength(1);
    expect(order.statusHistory.find((h) => h.toStatus === 'CANCELLED')?.note).toMatch(/Payment window expired/);
    expect(second.expired).toBe(0);
  });

  it('overlapping runs never double-release', async () => {
    const v = await variant(20);
    const orders = [];
    for (let i = 0; i < 5; i++) orders.push(await placeOrder(v.id, 2));
    expect(await stockOf(v.id)).toEqual({ stock: 20, reservedStock: 10 });
    for (const o of orders) await expireNow(o.id);

    const runs = await Promise.all([expireUnpaidOrders(), expireUnpaidOrders(), expireUnpaidOrders()]);
    const mine = new Set(orders.map((o) => o.id));
    expect(await stockOf(v.id)).toEqual({ stock: 20, reservedStock: 0 });
    expect(await db.stockMovement.count({ where: { refId: { in: [...mine] }, reason: 'RELEASE' } })).toBe(5);
    expect(runs.reduce((n, r) => n + r.expired, 0)).toBeGreaterThanOrEqual(5);
    for (const o of orders) expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('CANCELLED');
  });

  it('asks Razorpay first: a payment that went through marks the order paid instead', async () => {
    const v = await variant(5);
    const o = await placeOrder(v.id, 1);
    const rzpOrder = await withRazorpayOrder(o);
    razorpayPays(rzpOrder, o.grandTotal);
    await expireNow(o.id);
    const r = await expireUnpaidOrders();
    expect(r.paid).toBeGreaterThanOrEqual(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PAID');
    expect(await stockOf(v.id)).toEqual({ stock: 4, reservedStock: 0 });
    expect(await db.stockMovement.count({ where: { refId: o.id, reason: 'RELEASE' } })).toBe(0);
  });

  it('a failed payment attempt doesn’t stop the expiry', async () => {
    const v = await variant(5);
    const o = await placeOrder(v.id, 1);
    const rzpOrder = await withRazorpayOrder(o);
    razorpayPays(rzpOrder, o.grandTotal, 'failed');
    await expireNow(o.id);
    await expireUnpaidOrders();
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('CANCELLED');
  });

  it('if Razorpay is unreachable it waits (up to an hour past expiry) instead of releasing blindly', async () => {
    const v = await variant(5);
    const o = await placeOrder(v.id, 1);
    await withRazorpayOrder(o);
    await expireNow(o.id, 60_000);
    fake.down = true;
    const r = await expireUnpaidOrders();
    expect(r.deferred).toBeGreaterThanOrEqual(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PENDING');
    await expireNow(o.id, 2 * 60 * 60_000); // two hours past expiry: release anyway
    await expireUnpaidOrders();
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('CANCELLED');
    expect(await stockOf(v.id)).toEqual({ stock: 5, reservedStock: 0 });
  });

  it('leaves unexpired orders alone', async () => {
    const v = await variant(5);
    const o = await placeOrder(v.id, 1);
    await expireUnpaidOrders();
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PENDING');
  });
});

describe('reconciliation', () => {
  it('fixes an order Razorpay shows as paid but we still have as PENDING', async () => {
    const v = await variant(5);
    const o = await placeOrder(v.id, 2);
    const rzpOrder = await withRazorpayOrder(o);
    razorpayPays(rzpOrder, o.grandTotal); // paid, but our verify call and webhook never arrived
    const r = await reconcilePayments();
    expect(r.fixed).toBeGreaterThanOrEqual(1);
    const order = await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { invoice: true } });
    expect(order.status).toBe('PAID');
    expect(order.invoice).not.toBeNull();
    expect(await stockOf(v.id)).toEqual({ stock: 3, reservedStock: 0 });
    // A second run finds nothing more to do.
    await reconcilePayments();
    expect(await db.stockMovement.count({ where: { refId: o.id, reason: 'SALE' } })).toBe(1);
  });

  it('reports an order we have as paid that Razorpay doesn’t confirm, without changing it', async () => {
    const v = await variant(5);
    const o = await placeOrder(v.id, 1);
    const rzpOrder = await withRazorpayOrder(o);
    const p = razorpayPays(rzpOrder, o.grandTotal);
    const row = await db.payment.findFirstOrThrow({ where: { razorpayOrderId: rzpOrder } });
    await markOrderPaid(o.id, row.id, p);
    await db.payment.update({ where: { id: row.id }, data: { capturedAt: new Date(Date.now() - 10 * 60_000) } });
    fake.payments.set(p.id, { ...p, status: 'refunded', amount: 1 }); // Razorpay disagrees

    const r = await reconcilePayments();
    expect(r.mismatches).toBeGreaterThanOrEqual(1);
    expect(await db.paymentIssue.findFirst({ where: { razorpayPaymentId: p.id } })).toMatchObject({ kind: 'RECONCILE_MISMATCH', orderId: o.id });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PAID');
  });
});

describe('housekeeping', () => {
  it('deletes only what has no further use', async () => {
    const day = 24 * 60 * 60_000;
    const old = new Date(Date.now() - 31 * day);
    const oldGuest = await db.cart.create({ data: { sessionId: `${tag}-old`, updatedAt: old } });
    const newGuest = await db.cart.create({ data: { sessionId: `${tag}-new` } });
    const user = await createUser();
    const userCart = await db.cart.create({ data: { userId: user.id, updatedAt: old } });
    const expiredToken = await db.authToken.create({ data: { userId: user.id, type: 'EMAIL_VERIFY', tokenHash: `${tag}-a`, expiresAt: new Date(Date.now() - 1000) } });
    const liveToken = await db.authToken.create({ data: { userId: user.id, type: 'PASSWORD_RESET', tokenHash: `${tag}-b`, expiresAt: new Date(Date.now() + day) } });
    const oldEvent = await db.webhookEvent.create({ data: { eventId: `${tag}-old`, type: 'payment.captured', payload: {}, processedAt: new Date(Date.now() - 91 * day) } });
    const recentEvent = await db.webhookEvent.create({ data: { eventId: `${tag}-recent`, type: 'payment.captured', payload: {}, processedAt: new Date(Date.now() - 10 * day) } });
    const unprocessed = await db.webhookEvent.create({ data: { eventId: `${tag}-unprocessed`, type: 'payment.captured', payload: {} } });

    const r = await housekeeping();
    expect(r.guestCarts).toBeGreaterThanOrEqual(1);
    expect(await db.cart.findUnique({ where: { id: oldGuest.id } })).toBeNull();
    expect(await db.cart.findUnique({ where: { id: newGuest.id } })).not.toBeNull();
    expect(await db.cart.findUnique({ where: { id: userCart.id } })).not.toBeNull();
    expect(await db.authToken.findUnique({ where: { id: expiredToken.id } })).toBeNull();
    expect(await db.authToken.findUnique({ where: { id: liveToken.id } })).not.toBeNull();
    expect(await db.webhookEvent.findUnique({ where: { id: oldEvent.id } })).toBeNull();
    expect(await db.webhookEvent.findUnique({ where: { id: recentEvent.id } })).not.toBeNull();
    expect(await db.webhookEvent.findUnique({ where: { id: unprocessed.id } })).not.toBeNull();
    await db.cart.deleteMany({ where: { id: { in: [newGuest.id, userCart.id] } } });
  });
});

describe('job runs, the cron secret and Run now', () => {
  it('records each run with its counts, and skips while another run is going', async () => {
    const r = await runJob('housekeeping', 'SCRIPT');
    expect(r.ok).toBe(true);
    const row = await db.jobRun.findUniqueOrThrow({ where: { id: r.runId! } });
    expect(row).toMatchObject({ job: 'housekeeping', trigger: 'SCRIPT', ok: true });
    expect(row.counts).toMatchObject({ guestCarts: expect.any(Number), authTokens: expect.any(Number) });

    const running = await db.jobRun.create({ data: { job: 'reconcile', trigger: 'CRON', startedAt: new Date() } });
    expect(await runJob('reconcile', 'MANUAL')).toMatchObject({ ok: false, skipped: true });
    await db.jobRun.update({ where: { id: running.id }, data: { startedAt: new Date(Date.now() - 20 * 60_000) } }); // crashed long ago
    expect((await runJob('reconcile', 'MANUAL')).ok).toBe(true);
    await db.jobRun.deleteMany({ where: { id: running.id } });
  });

  it('cron routes need the CRON_SECRET (Bearer or x-cron-secret)', async () => {
    const call = (headers: Record<string, string>) => expireRoute.GET(new NextRequest('http://localhost/api/cron/expire-orders', { headers }));
    expect((await call({})).status).toBe(401);
    expect((await call({ authorization: 'Bearer wrong-secret-wrong-secret!!' })).status).toBe(401);
    expect((await call({ 'x-cron-secret': CRON_SECRET.slice(0, -1) })).status).toBe(401);
    expect((await call({ authorization: `Bearer ${CRON_SECRET}` })).status).toBe(200);
    expect((await call({ 'x-cron-secret': CRON_SECRET })).status).toBe(200);
  });

  it('Run now is ADMIN only', async () => {
    const fd = () => {
      const f = new FormData();
      f.set('job', 'housekeeping');
      return f;
    };
    const staff = await createUser({ role: 'STAFF', verified: true });
    session = { user: { id: staff.id, role: 'STAFF', email: 'x@example.com' }, sessionVersion: staff.sessionVersion, expires: new Date(Date.now() + 60_000).toISOString() };
    expect(await runJobNowAction({}, fd())).toMatchObject({ ok: false, message: expect.stringMatching(/access/) });

    const admin = await createUser({ role: 'ADMIN', verified: true });
    session = { user: { id: admin.id, role: 'ADMIN', email: 'x@example.com' }, sessionVersion: admin.sessionVersion, expires: new Date(Date.now() + 60_000).toISOString() };
    expect(await runJobNowAction({}, fd())).toMatchObject({ ok: true, message: expect.stringMatching(/^Done/) });
    const bad = new FormData();
    bad.set('job', 'drop-tables');
    expect(await runJobNowAction({}, bad)).toMatchObject({ ok: false, message: 'Unknown job.' });
    await db.auditLog.deleteMany({ where: { actorId: { in: [staff.id, admin.id] } } });
  });
});
