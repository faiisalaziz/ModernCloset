import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import { NextRequest } from 'next/server';
import { db } from '../../src/lib/db';
import type { CartResponse } from '../../src/lib/cart/types';
import type { CreateOrderResponse, QuoteResponse } from '../../src/lib/checkout/types';
import { RUN, cleanup, createUser } from '../auth/helpers';

// Checkout through its real API routes: server pricing, GST, stock locking and reservations,
// idempotency, expiry, access to the order page and the dev-only "mark paid".

let session: Session | null = null;
vi.mock('@/auth', () => ({ auth: async () => session }));

const itemsRoute = await import('../../src/app/api/cart/items/route');
const quoteRoute = await import('../../src/app/api/checkout/quote/route');
const orderRoute = await import('../../src/app/api/checkout/create-order/route');
const { CART_COOKIE } = await import('../../src/server/cart/cookie');
const { findOrderForViewer } = await import('../../src/server/orders/access');
const { markPaidForDev } = await import('../../src/server/orders/dev-payment');
const { expireStaleOrders } = await import('../../src/server/orders/release');

const tag = `co-${RUN.toLowerCase()}`;
const PIN_KA = '560001'; // Karnataka, same state as the business → CGST + SGST
const PIN_DL = '110001'; // Delhi → IGST, with its own ₹49 shipping charge
const PIN_NO = '799999'; // not serviceable
let categoryId = '';
let colorId = '';
let sku = 0;
const createdPins: string[] = [];
let oldBusinessState: unknown = undefined;

async function variant(opts: { price?: number; stock?: number; gst?: number | null } = {}) {
  const p = await db.product.create({
    data: {
      name: `Checkout Tee ${++sku}`,
      slug: `${tag}-${sku}`,
      categoryId,
      status: 'PUBLISHED',
      sizeGuideNote: 'x',
      gstRateOverride: opts.gst ?? null,
      variants: { create: { sku: `${tag}-${sku}`, size: 'M', colorId, price: opts.price ?? 105_000, mrp: 200_000, stock: opts.stock ?? 10 } },
    },
    include: { variants: true },
  });
  return p.variants[0]!;
}

const address = (pincode = PIN_KA, state = pincode === PIN_DL ? 'Delhi' : 'Karnataka') => ({
  fullName: 'Asha Rao',
  phone: '9876543210',
  line1: '12 MG Road',
  city: pincode === PIN_DL ? 'New Delhi' : 'Bengaluru',
  state,
  pincode,
});

class Shopper {
  cookie: string | null = null;
  ip = `${tag}-${Math.random().toString(36).slice(2)}`;
  email = `guest-${Math.random().toString(36).slice(2, 8)}@${tag}.example.com`;
  private req(path: string, body: unknown) {
    const h: Record<string, string> = { host: 'localhost', origin: 'http://localhost', 'x-forwarded-for': this.ip, 'content-type': 'application/json' };
    if (this.cookie) h.cookie = `${CART_COOKIE}=${this.cookie}`;
    return new NextRequest(`http://localhost${path}`, { method: 'POST', headers: h, body: JSON.stringify(body) });
  }
  private keep(res: Response) {
    const set = res.headers.get('set-cookie');
    if (set?.startsWith(`${CART_COOKIE}=`)) this.cookie = set.slice(CART_COOKIE.length + 1).split(';')[0]! || null;
  }
  async add(variantId: string, quantity = 1) {
    const res = await itemsRoute.POST(this.req('/api/cart/items', { variantId, quantity }));
    this.keep(res);
    return (await res.json()) as CartResponse;
  }
  async quote(pincode = PIN_KA, state?: string) {
    const res = await quoteRoute.POST(this.req('/api/checkout/quote', state ? { pincode, state } : { pincode }));
    return { status: res.status, body: (await res.json()) as QuoteResponse };
  }
  async order(body: Record<string, unknown>) {
    const res = await orderRoute.POST(this.req('/api/checkout/create-order', body));
    return { status: res.status, body: (await res.json()) as CreateOrderResponse };
  }
  /** Quote, then place the order with what the quote showed. */
  async checkout(opts: { pincode?: string; key?: string; extra?: Record<string, unknown>; fingerprint?: string } = {}) {
    const pin = opts.pincode ?? PIN_KA;
    const q = await this.quote(pin);
    const fingerprint = opts.fingerprint ?? (q.body.ok ? q.body.quote.fingerprint : 'f'.repeat(64));
    return this.order({ idempotencyKey: opts.key ?? crypto.randomUUID(), quoteFingerprint: fingerprint, contact: { email: this.email, phone: '9876543210' }, address: address(pin), ...opts.extra });
  }
}

const okOrder = (r: { body: CreateOrderResponse }) => {
  if (!r.body.ok) throw new Error(`Expected an order, got ${r.body.code}: ${r.body.error}`);
  return r.body;
};
const orderOf = (n: string) => db.order.findUniqueOrThrow({ where: { orderNumber: n }, include: { items: true, statusHistory: true } });
const stockOf = (id: string) => db.productVariant.findUniqueOrThrow({ where: { id }, select: { stock: true, reservedStock: true } });

function signInAs(u: { id: string; role: Session['user']['role']; sessionVersion: number }) {
  session = { user: { id: u.id, role: u.role, email: 'x@example.com' }, sessionVersion: u.sessionVersion, expires: new Date(Date.now() + 60_000).toISOString() };
}

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `Checkout ${RUN}`, slug: `${tag}-cat` } })).id;
  colorId = (await db.color.create({ data: { name: `CoNavy${RUN}`, hex: '#1f2a44' } })).id;
  for (const [pincode, state, shippingCharge, isActive] of [
    [PIN_KA, 'Karnataka', null, true],
    [PIN_DL, 'Delhi', 4_900, true],
  ] as const) {
    const exists = await db.serviceablePincode.findUnique({ where: { pincode } });
    if (!exists) {
      await db.serviceablePincode.create({ data: { pincode, city: `T${tag}`, state, shippingCharge, isActive } });
      createdPins.push(pincode);
    } else await db.serviceablePincode.update({ where: { pincode }, data: { state, shippingCharge, isActive } });
  }
  const s = await db.setting.findUnique({ where: { key: 'business.state' } });
  oldBusinessState = s?.value;
  await db.setting.upsert({ where: { key: 'business.state' }, create: { key: 'business.state', value: 'Karnataka' }, update: { value: 'Karnataka' } });
});

beforeEach(() => {
  session = null;
});

afterAll(async () => {
  const orders = await db.order.findMany({ where: { items: { some: { sku: { startsWith: tag } } } }, select: { id: true } });
  const ids = orders.map((o) => o.id);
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
  await db.rateLimit.deleteMany({ where: { key: { contains: tag } } });
  await cleanup();
});

describe('pricing comes from the database', () => {
  it('ignores tampered prices and totals: extra fields are rejected outright', async () => {
    const v = await variant();
    const s = new Shopper();
    await s.add(v.id);
    const q = await s.quote();
    expect(q.body.ok).toBe(true);
    for (const extra of [{ grandTotal: 1 }, { subtotal: 1 }, { items: [{ variantId: v.id, price: 1 }] }, { shipping: 0 }]) {
      const r = await s.checkout({ extra });
      expect(r.status, JSON.stringify(extra)).toBe(400);
    }
    const r = await s.checkout({ extra: { address: { ...address(), price: 1 } } });
    expect(r.status).toBe(400);
    expect(await db.order.count({ where: { email: s.email } })).toBe(0);
  });

  it('charges the database price, never a client value', async () => {
    const v = await variant({ price: 105_000 });
    const s = new Shopper();
    await s.add(v.id, 2);
    const order = await orderOf(okOrder(await s.checkout()).orderNumber);
    expect(order).toMatchObject({ subtotal: 210_000, shippingTotal: 0, grandTotal: 210_000, status: 'PENDING' });
    expect(order.items[0]).toMatchObject({ unitPrice: 105_000, quantity: 2, lineTotal: 210_000, mrp: 200_000, sku: v.sku, size: 'M', colorName: `CoNavy${RUN}` });
  });
});

describe('GST on the order', () => {
  it('Karnataka → Karnataka: CGST + SGST, stored on the order and each item', async () => {
    const v = await variant({ price: 105_000 });
    const s = new Shopper();
    await s.add(v.id, 2);
    const o = await orderOf(okOrder(await s.checkout({ pincode: PIN_KA })).orderNumber);
    expect(o).toMatchObject({ taxableTotal: 200_000, taxTotal: 10_000, cgstTotal: 5_000, sgstTotal: 5_000, igstTotal: 0, pricesIncludeGst: true, placeOfSupply: 'Karnataka' });
    expect(o.items[0]).toMatchObject({ gstRate: 500, gstAmount: 10_000, taxableValue: 200_000, cgstAmount: 5_000, sgstAmount: 5_000, igstAmount: 0 });
  });

  it('Karnataka → Delhi: IGST, with the pincode’s own shipping charge', async () => {
    const v = await variant({ price: 105_000, gst: 1200 });
    const s = new Shopper();
    await s.add(v.id, 2);
    const o = await orderOf(okOrder(await s.checkout({ pincode: PIN_DL })).orderNumber);
    expect(o).toMatchObject({ shippingTotal: 4_900, grandTotal: 214_900, cgstTotal: 0, sgstTotal: 0, placeOfSupply: 'Delhi' });
    expect(o.items[0]!.gstRate).toBe(1200); // the product's override
    expect(o.igstTotal).toBe(o.taxTotal);
    expect(o.igstTotal).toBe(210_000 - Math.round((210_000 * 10_000) / 11_200));
  });
});

describe('address checks', () => {
  it('rejects an unserviceable pincode (quote and order)', async () => {
    const v = await variant();
    const s = new Shopper();
    await s.add(v.id);
    expect(await s.quote(PIN_NO)).toMatchObject({ status: 422, body: { ok: false, code: 'UNSERVICEABLE' } });
    const r = await s.order({ idempotencyKey: crypto.randomUUID(), quoteFingerprint: 'a'.repeat(64), contact: { email: s.email, phone: '9876543210' }, address: address(PIN_NO, 'Tripura') });
    expect(r).toMatchObject({ status: 422, body: { ok: false, code: 'UNSERVICEABLE' } });
  });

  it('rejects a state that doesn’t match the pincode', async () => {
    const v = await variant();
    const s = new Shopper();
    await s.add(v.id);
    expect(await s.quote(PIN_KA, 'Goa')).toMatchObject({ status: 422, body: { code: 'STATE_MISMATCH' } });
  });

  it('gives field-by-field errors', async () => {
    const s = new Shopper();
    await s.add((await variant()).id);
    const r = await s.order({ idempotencyKey: crypto.randomUUID(), quoteFingerprint: 'a'.repeat(64), contact: { email: 'nope', phone: '123' }, address: { ...address(), pincode: '12' } });
    expect(r.status).toBe(400);
    expect(!r.body.ok && r.body.fields).toMatchObject({ 'contact.email': expect.any(String), 'contact.phone': expect.any(String), 'address.pincode': expect.any(String) });
  });
});

describe('stock reservation', () => {
  it('reserves stock in one transaction: reservedStock, RESERVE movement, history, expiry and order number', async () => {
    const v = await variant({ stock: 10 });
    const s = new Shopper();
    await s.add(v.id, 3);
    const before = Date.now();
    const o = await orderOf(okOrder(await s.checkout()).orderNumber);
    expect(await stockOf(v.id)).toEqual({ stock: 10, reservedStock: 3 });
    const moves = await db.stockMovement.findMany({ where: { refId: o.id } });
    expect(moves.map((m) => [m.reason, m.change, m.variantId])).toEqual([['RESERVE', 3, v.id]]);
    expect(o.statusHistory.map((h) => [h.fromStatus, h.toStatus])).toEqual([[null, 'PENDING']]);
    expect(o.orderNumber).toMatch(/^WEB-\d{4}-\d{6}$/);
    const minutes = (o.expiresAt!.getTime() - before) / 60_000;
    expect(minutes).toBeGreaterThan(29);
    expect(minutes).toBeLessThan(31);
  });

  it('two checkouts at once for the last unit: exactly one succeeds', async () => {
    const v = await variant({ stock: 1 });
    const a = new Shopper();
    const b = new Shopper();
    await a.add(v.id);
    await b.add(v.id);
    const [qa, qb] = [await a.quote(), await b.quote()];
    const body = (s: Shopper, q: typeof qa) => ({ idempotencyKey: crypto.randomUUID(), quoteFingerprint: q.body.ok ? q.body.quote.fingerprint : '', contact: { email: s.email, phone: '9876543210' }, address: address() });
    const results = await Promise.all([a.order(body(a, qa)), b.order(body(b, qb))]);
    expect(results.filter((r) => r.body.ok)).toHaveLength(1);
    expect(results.find((r) => !r.body.ok)!.body).toMatchObject({ code: 'OUT_OF_STOCK' });
    expect(await stockOf(v.id)).toEqual({ stock: 1, reservedStock: 1 });
  });

  it('many concurrent checkouts never over-reserve', async () => {
    const v = await variant({ stock: 3 });
    const shoppers = Array.from({ length: 6 }, () => new Shopper());
    for (const s of shoppers) await s.add(v.id);
    const results = await Promise.all(shoppers.map((s) => s.checkout()));
    expect(results.filter((r) => r.body.ok)).toHaveLength(3);
    expect(await stockOf(v.id)).toEqual({ stock: 3, reservedStock: 3 });
  });

  it('stock that fell while on the page: the quantity is lowered and the shopper confirms the new total', async () => {
    const v = await variant({ stock: 2 });
    const s = new Shopper();
    await s.add(v.id, 2);
    const q = await s.quote();
    await db.productVariant.update({ where: { id: v.id }, data: { reservedStock: 1 } }); // someone else's pending order
    const r = await s.order({ idempotencyKey: crypto.randomUUID(), quoteFingerprint: q.body.ok ? q.body.quote.fingerprint : '', contact: { email: s.email, phone: '9876543210' }, address: address() });
    expect(r.body).toMatchObject({ ok: false, code: 'PRICE_CHANGED', quote: { lines: [{ quantity: 1 }] } });
    expect(await stockOf(v.id)).toEqual({ stock: 2, reservedStock: 1 });
    await db.productVariant.update({ where: { id: v.id }, data: { reservedStock: 0 } });
  });

  it('stock that sold out while on the page blocks the order with a clear message', async () => {
    const v = await variant({ stock: 1 });
    const s = new Shopper();
    await s.add(v.id);
    const q = await s.quote();
    await db.productVariant.update({ where: { id: v.id }, data: { reservedStock: 1 } }); // someone else's pending order
    const r = await s.order({ idempotencyKey: crypto.randomUUID(), quoteFingerprint: q.body.ok ? q.body.quote.fingerprint : '', contact: { email: s.email, phone: '9876543210' }, address: address() });
    expect(r.body).toMatchObject({ ok: false, code: 'OUT_OF_STOCK', error: expect.stringMatching(/just sold out/) });
    expect(await stockOf(v.id)).toEqual({ stock: 1, reservedStock: 1 });
    await db.productVariant.update({ where: { id: v.id }, data: { reservedStock: 0 } });
  });

  it('the shopper\u2019s own pending order doesn\u2019t make their bag look sold out', async () => {
    const v = await variant({ stock: 1 });
    const s = new Shopper();
    await s.add(v.id);
    okOrder(await s.checkout());
    expect((await s.quote()).body).toMatchObject({ ok: true });
    const again = okOrder(await s.checkout());
    expect(again.reused).toBe(true);
    expect(await stockOf(v.id)).toEqual({ stock: 1, reservedStock: 1 });
  });
});

describe('idempotency and reuse', () => {
  it('a double submit with the same key creates one order', async () => {
    const v = await variant({ stock: 5 });
    const s = new Shopper();
    await s.add(v.id);
    const q = await s.quote();
    const body = { idempotencyKey: crypto.randomUUID(), quoteFingerprint: q.body.ok ? q.body.quote.fingerprint : '', contact: { email: s.email, phone: '9876543210' }, address: address() };
    const [r1, r2] = await Promise.all([s.order(body), s.order(body)]);
    const r3 = await s.order(body); // refresh / retry later
    const numbers = [r1, r2, r3].map((r) => okOrder(r).orderNumber);
    expect(new Set(numbers).size).toBe(1);
    // Every retry gets the same, working guest link.
    const urls = [r1, r2, r3].map((r) => okOrder(r).url);
    expect(new Set(urls).size).toBe(1);
    const token = new URL(urls[0]!, 'http://x').searchParams.get('t');
    expect(await findOrderForViewer(numbers[0]!, { userId: null, token })).not.toBeNull();
    expect(await db.order.count({ where: { email: s.email } })).toBe(1);
    expect(await stockOf(v.id)).toEqual({ stock: 5, reservedStock: 1 });
  });

  it('a new attempt with the same bag reuses the unexpired PENDING order', async () => {
    const v = await variant();
    const s = new Shopper();
    await s.add(v.id);
    const first = okOrder(await s.checkout());
    const again = okOrder(await s.checkout()); // new key, same bag and details
    expect(again).toMatchObject({ orderNumber: first.orderNumber, reused: true });
    expect(await stockOf(v.id)).toMatchObject({ reservedStock: 1 });
  });

  it('a changed bag replaces the old PENDING order and gives its stock back', async () => {
    const v = await variant();
    const s = new Shopper();
    await s.add(v.id);
    const first = okOrder(await s.checkout());
    await s.add(v.id); // now 2
    const second = okOrder(await s.checkout());
    expect(second.orderNumber).not.toBe(first.orderNumber);
    expect((await orderOf(first.orderNumber)).status).toBe('CANCELLED');
    expect(await stockOf(v.id)).toMatchObject({ reservedStock: 2 });
  });

  it('a key from someone else’s order is refused', async () => {
    const s = new Shopper();
    await s.add((await variant()).id);
    const key = crypto.randomUUID();
    okOrder(await s.checkout({ key }));
    const other = new Shopper();
    await other.add((await variant()).id);
    expect((await other.checkout({ key })).body).toMatchObject({ ok: false, code: 'CONFLICT' });
  });
});

describe('price changes and expiry', () => {
  it('a price change after the quote asks the shopper to confirm the new total', async () => {
    const v = await variant({ price: 105_000 });
    const s = new Shopper();
    await s.add(v.id);
    const q = await s.quote();
    await db.productVariant.update({ where: { id: v.id }, data: { price: 115_000 } });
    const body = { idempotencyKey: crypto.randomUUID(), quoteFingerprint: q.body.ok ? q.body.quote.fingerprint : '', contact: { email: s.email, phone: '9876543210' }, address: address() };
    const r = await s.order(body);
    expect(r).toMatchObject({ status: 409, body: { ok: false, code: 'PRICE_CHANGED', quote: { subtotal: 115_000 } } });
    const newQuote = !r.body.ok ? r.body.quote! : null;
    const confirmed = okOrder(await s.order({ ...body, quoteFingerprint: newQuote!.fingerprint }));
    expect((await orderOf(confirmed.orderNumber)).grandTotal).toBe(115_000 + 9_900); // below free shipping
  });

  it('an expired reservation is released and a new order can be placed', async () => {
    const v = await variant({ stock: 1 });
    const s = new Shopper();
    await s.add(v.id);
    const first = okOrder(await s.checkout());
    await db.order.update({ where: { orderNumber: first.orderNumber }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const second = okOrder(await s.checkout());
    expect(second.orderNumber).not.toBe(first.orderNumber);
    const old = await orderOf(first.orderNumber);
    expect(old.status).toBe('CANCELLED');
    expect(old.statusHistory.at(-1)?.note).toMatch(/expired/);
    expect(await stockOf(v.id)).toEqual({ stock: 1, reservedStock: 1 });
  });

  it('the expiry job releases stock of unpaid orders past their window', async () => {
    const v = await variant({ stock: 4 });
    const s = new Shopper();
    await s.add(v.id, 2);
    const o = okOrder(await s.checkout());
    await db.order.update({ where: { orderNumber: o.orderNumber }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await expireStaleOrders()).toBeGreaterThanOrEqual(1);
    expect(await stockOf(v.id)).toEqual({ stock: 4, reservedStock: 0 });
    const moves = await db.stockMovement.findMany({ where: { refId: (await orderOf(o.orderNumber)).id }, orderBy: { createdAt: 'asc' } });
    expect(moves.map((m) => [m.reason, m.change])).toEqual([
      ['RESERVE', 2],
      ['RELEASE', -2],
    ]);
  });
});

describe('who may order', () => {
  it('blocks a logged-in user who hasn’t verified their email', async () => {
    const u = await createUser();
    signInAs(u);
    const s = new Shopper();
    await s.add((await variant()).id);
    expect((await s.checkout()).body).toMatchObject({ ok: false, code: 'VERIFY_EMAIL' });
  });

  it('lets a verified user order and saves the address when asked', async () => {
    const u = await createUser({ verified: true });
    signInAs(u);
    const s = new Shopper();
    s.email = u.email;
    await s.add((await variant()).id);
    const o = await orderOf(okOrder(await s.checkout({ extra: { saveAddress: true } })).orderNumber);
    expect(o.userId).toBe(u.id);
    expect(await db.address.findMany({ where: { userId: u.id }, select: { pincode: true, state: true, isDefault: true } })).toEqual([{ pincode: PIN_KA, state: 'Karnataka', isDefault: true }]);
  });

  it('blocks a blocked user, including as a guest with their email', async () => {
    const u = await createUser({ verified: true, isBlocked: true });
    signInAs(u); // stale session: getCurrentUser refuses blocked users
    const s = new Shopper();
    await s.add((await variant()).id);
    expect((await s.checkout()).body).toMatchObject({ ok: false, code: 'BLOCKED' });
    session = null;
    s.email = u.email;
    expect((await s.checkout()).body).toMatchObject({ ok: false, code: 'BLOCKED' });
  });
});

describe('order page access and the dev payment helper', () => {
  it('guests open their order only with the secret link; owners with their account', async () => {
    const s = new Shopper();
    await s.add((await variant()).id);
    const r = okOrder(await s.checkout());
    const token = new URL(r.url, 'http://x').searchParams.get('t');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await findOrderForViewer(r.orderNumber, { userId: null, token })).not.toBeNull();
    expect(await findOrderForViewer(r.orderNumber, { userId: null, token: 'x'.repeat(43) })).toBeNull();
    expect(await findOrderForViewer(r.orderNumber, { userId: null, token: null })).toBeNull();
    const stranger = await createUser({ verified: true });
    expect(await findOrderForViewer(r.orderNumber, { userId: stranger.id, token: null })).toBeNull();
  });

  it('dev "mark paid" turns the reservation into a sale and empties those items from the bag', async () => {
    const v = await variant({ stock: 5 });
    const s = new Shopper();
    await s.add(v.id, 2);
    const r = okOrder(await s.checkout());
    const token = new URL(r.url, 'http://x').searchParams.get('t');
    expect(await markPaidForDev(r.orderNumber, { userId: null, token: null })).toMatchObject({ ok: false, status: 404 });
    expect(await markPaidForDev(r.orderNumber, { userId: null, token })).toEqual({ ok: true });
    const o = await orderOf(r.orderNumber);
    expect(o.status).toBe('PAID');
    expect(o.paidAt).not.toBeNull();
    expect(o.statusHistory.map((h) => h.toStatus)).toEqual(['PENDING', 'PAID']);
    expect(await stockOf(v.id)).toEqual({ stock: 3, reservedStock: 0 });
    expect(await db.cartItem.count({ where: { variantId: v.id } })).toBe(0);
    expect(await markPaidForDev(r.orderNumber, { userId: null, token })).toMatchObject({ ok: false, status: 409 });
  });

  it('dev "mark paid" is refused in production', async () => {
    const original = process.env.NODE_ENV;
    vi.stubEnv('NODE_ENV', 'production');
    try {
      expect(await markPaidForDev('WEB-2026-000001', { userId: null, token: null })).toMatchObject({ ok: false, status: 404 });
    } finally {
      vi.unstubAllEnvs();
      expect(process.env.NODE_ENV).toBe(original);
    }
  });
});
