import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import { NextRequest } from 'next/server';
import { db } from '../../src/lib/db';
import type { CartResponse } from '../../src/lib/cart/types';
import type { CreateOrderResponse, QuoteResponse } from '../../src/lib/checkout/types';
import { RUN, cleanup, createUser } from '../auth/helpers';

// Coupons end to end, through the real bag and checkout routes: discounts and their allocation, GST on
// discounted lines, every rule, reservations (held by unpaid orders, released on expiry), redemption only
// when paid, the last-use race, and the admin rules.

let session: Session | null = null;
vi.mock('@/auth', () => ({ auth: async () => session }));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (fn: () => unknown) => fn }));

const itemsRoute = await import('../../src/app/api/cart/items/route');
const couponRoute = await import('../../src/app/api/cart/coupon/route');
const cartRoute = await import('../../src/app/api/cart/route');
const quoteRoute = await import('../../src/app/api/checkout/quote/route');
const orderRoute = await import('../../src/app/api/checkout/create-order/route');
const { CART_COOKIE } = await import('../../src/server/cart/cookie');
const { markOrderPaid } = await import('../../src/server/payments/mark-paid');
const { releasePendingOrder } = await import('../../src/server/orders/release');
const couponAdmin = await import('../../src/server/coupons/admin');
const couponActions = await import('../../src/app/admin/coupons/actions');
const { setEmailService } = await import('../../src/server/email');

const tag = `cp-${RUN.toLowerCase()}`;
const PIN = '560001';
let parentCat = '';
let childCat = '';
let otherCat = '';
let colorId = '';
let n = 0;
const createdPins: string[] = [];
let oldBusinessState: unknown = undefined;
setEmailService({ async send() {} });

async function variant(opts: { price?: number; mrp?: number; categoryId?: string; stock?: number } = {}) {
  const p = await db.product.create({
    data: {
      name: `Coupon Item ${++n}`,
      slug: `${tag}-${n}`,
      categoryId: opts.categoryId ?? childCat,
      status: 'PUBLISHED',
      sizeGuideNote: 'x',
      hsnCode: '6109',
      variants: { create: { sku: `${tag}-${n}`.toUpperCase(), size: 'M', colorId, price: opts.price ?? 100_000, mrp: opts.mrp ?? opts.price ?? 100_000, stock: opts.stock ?? 20 } },
    },
    include: { variants: true },
  });
  return { ...p.variants[0]!, productId: p.id };
}

async function coupon(over: Partial<Parameters<typeof db.coupon.create>[0]['data']> & { categoryIds?: string[]; productIds?: string[] } = {}) {
  const { categoryIds = [], productIds = [], ...data } = over;
  return db.coupon.create({
    data: {
      code: `${tag}${++n}`.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20),
      type: 'PERCENT',
      value: 1000,
      ...data,
      categories: { create: categoryIds.map((categoryId) => ({ categoryId })) },
      products: { create: productIds.map((productId) => ({ productId })) },
    },
  });
}

const address = { fullName: 'Asha Rao', phone: '9876543210', line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: PIN };

class Shopper {
  cookie: string | null = null;
  ip = `${tag}-${Math.random().toString(36).slice(2)}`;
  email = `guest-${Math.random().toString(36).slice(2, 8)}@${tag}.example.com`;
  private req(path: string, method: string, body?: unknown) {
    const h: Record<string, string> = { host: 'localhost', origin: 'http://localhost', 'x-forwarded-for': this.ip, 'content-type': 'application/json' };
    if (this.cookie) h.cookie = `${CART_COOKIE}=${this.cookie}`;
    return new NextRequest(`http://localhost${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  private keep(res: Response) {
    const set = res.headers.get('set-cookie');
    if (set?.startsWith(`${CART_COOKIE}=`)) this.cookie = set.slice(CART_COOKIE.length + 1).split(';')[0]! || null;
  }
  async add(variantId: string, quantity = 1) {
    const res = await itemsRoute.POST(this.req('/api/cart/items', 'POST', { variantId, quantity }));
    this.keep(res);
    return (await res.json()) as CartResponse;
  }
  async apply(code: string) {
    const res = await couponRoute.POST(this.req('/api/cart/coupon', 'POST', { code }));
    return { status: res.status, body: (await res.json()) as CartResponse };
  }
  async remove() {
    return (await (await couponRoute.DELETE(this.req('/api/cart/coupon', 'DELETE'))).json()) as CartResponse;
  }
  async cart() {
    return (await (await cartRoute.GET(this.req('/api/cart', 'GET'))).json()) as CartResponse;
  }
  async quote() {
    const res = await quoteRoute.POST(this.req('/api/checkout/quote', 'POST', { pincode: PIN }));
    return (await res.json()) as QuoteResponse;
  }
  async checkout() {
    const q = await this.quote();
    const fingerprint = q.ok ? q.quote.fingerprint : 'f'.repeat(64);
    const res = await orderRoute.POST(
      this.req('/api/checkout/create-order', 'POST', { idempotencyKey: randomUUID(), quoteFingerprint: fingerprint, contact: { email: this.email, phone: '9876543210' }, address }),
    );
    return { status: res.status, body: (await res.json()) as CreateOrderResponse, quote: q };
  }
}

const okCart = (r: { body: CartResponse } | CartResponse) => {
  const b = 'body' in r ? r.body : r;
  if (!b.ok) throw new Error(`Expected ok, got: ${b.error}`);
  return b.cart;
};
const orderOf = (n: string) => db.order.findUniqueOrThrow({ where: { orderNumber: n }, include: { items: true } });

async function pay(orderNumber: string) {
  const o = await db.order.findUniqueOrThrow({ where: { orderNumber } });
  const ro = `order_${randomUUID().slice(0, 14)}`;
  const p = await db.payment.create({ data: { orderId: o.id, status: 'CREATED', amount: o.grandTotal, razorpayOrderId: ro } });
  return markOrderPaid(o.id, p.id, { id: `pay_${randomUUID().slice(0, 14)}`, order_id: ro, amount: o.grandTotal, currency: 'INR', status: 'captured', method: 'upi' });
}

function signInAs(u: { id: string; role: Session['user']['role']; sessionVersion: number } | null) {
  session = u ? { user: { id: u.id, role: u.role, email: 'x@example.com' }, sessionVersion: u.sessionVersion, expires: new Date(Date.now() + 60_000).toISOString() } : null;
}

beforeAll(async () => {
  parentCat = (await db.category.create({ data: { name: `Jackets ${RUN}`, slug: `${tag}-jackets` } })).id;
  childCat = (await db.category.create({ data: { name: `Puffers ${RUN}`, slug: `${tag}-puffers`, parentId: parentCat } })).id;
  otherCat = (await db.category.create({ data: { name: `Tees ${RUN}`, slug: `${tag}-tees` } })).id;
  colorId = (await db.color.create({ data: { name: `CpBlack${RUN}`, hex: '#111111' } })).id;
  if (!(await db.serviceablePincode.findUnique({ where: { pincode: PIN } }))) {
    await db.serviceablePincode.create({ data: { pincode: PIN, city: `T${tag}`, state: 'Karnataka' } });
    createdPins.push(PIN);
  }
  oldBusinessState = (await db.setting.findUnique({ where: { key: 'business.state' } }))?.value;
  await db.setting.upsert({ where: { key: 'business.state' }, create: { key: 'business.state', value: 'Karnataka' }, update: { value: 'Karnataka' } });
});

beforeEach(() => {
  session = null;
});

afterAll(async () => {
  const products = await db.product.findMany({ where: { slug: { startsWith: tag } }, select: { id: true } });
  const pids = products.map((p) => p.id);
  const orders = await db.order.findMany({ where: { items: { some: { variant: { productId: { in: pids } } } } }, select: { id: true } });
  const ids = orders.map((o) => o.id);
  await db.emailLog.deleteMany({ where: { recipient: { contains: tag } } });
  await db.couponRedemption.deleteMany({ where: { orderId: { in: ids } } });
  await db.invoice.deleteMany({ where: { orderId: { in: ids } } });
  await db.payment.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderNote.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderStatusHistory.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: ids } } });
  await db.order.deleteMany({ where: { id: { in: ids } } });
  await db.cart.deleteMany({ where: { items: { some: { variant: { productId: { in: pids } } } } } });
  await db.stockMovement.deleteMany({ where: { variant: { productId: { in: pids } } } });
  await db.product.deleteMany({ where: { id: { in: pids } } });
  const coupons = await db.coupon.findMany({ where: { code: { startsWith: tag.toUpperCase().replace(/[^A-Z0-9]/g, '') } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: coupons.map((c) => c.id) } } });
  await db.coupon.deleteMany({ where: { id: { in: coupons.map((c) => c.id) } } });
  await db.category.deleteMany({ where: { id: { in: [childCat, otherCat] } } });
  await db.category.deleteMany({ where: { id: parentCat } });
  await db.color.deleteMany({ where: { id: colorId } });
  await db.serviceablePincode.deleteMany({ where: { pincode: { in: createdPins } } });
  if (oldBusinessState === undefined) await db.setting.deleteMany({ where: { key: 'business.state' } });
  else await db.setting.update({ where: { key: 'business.state' }, data: { value: oldBusinessState as never } });
  await db.rateLimit.deleteMany({ where: { key: { contains: tag } } });
  await cleanup();
});

describe('discounts end to end', () => {
  it('percentage with a cap: bag, quote and order agree; lines add up; GST on the discounted lines', async () => {
    const c = await coupon({ value: 2000, maxDiscount: 50_000 }); // 20%, up to ₹500
    const a = await variant({ price: 349_900 });
    const b = await variant({ price: 129_900 });
    const s = new Shopper();
    await s.add(a.id);
    await s.add(b.id, 2);
    const cart = okCart(await s.apply(c.code.toLowerCase())); // case-insensitive
    expect(cart.coupon).toMatchObject({ code: c.code, discount: 50_000 });
    expect(cart.total).toBe(cart.subtotal - 50_000 + cart.shipping);

    const r = await s.checkout();
    if (!r.quote.ok || !r.body.ok) throw new Error('expected an order');
    expect(r.quote.quote).toMatchObject({ discount: 50_000, coupon: { code: c.code } });
    const o = await orderOf(r.body.orderNumber);
    expect(o).toMatchObject({ couponId: c.id, couponCode: c.code, discountTotal: 50_000, subtotal: 609_700, grandTotal: 559_700 });
    expect(o.items.reduce((s2, i) => s2 + i.discountAmount, 0)).toBe(50_000);
    for (const i of o.items) {
      expect(i.taxableValue + i.gstAmount).toBe(i.lineTotal - i.discountAmount);
      expect(i.cgstAmount + i.sgstAmount).toBe(i.gstAmount);
    }
    // Reserved, not redeemed, until paid.
    expect(await db.couponRedemption.count({ where: { couponId: c.id } })).toBe(0);
    expect((await pay(o.orderNumber)).result).toBe('paid');
    expect(await db.couponRedemption.findUniqueOrThrow({ where: { orderId: o.id } })).toMatchObject({ couponId: c.id, discountAmount: 50_000, email: s.email });
  });

  it('flat coupon larger than the bag: goods free, shipping still charged', async () => {
    const c = await coupon({ type: 'FLAT', value: 500_000 });
    const v = await variant({ price: 105_000 });
    const s = new Shopper();
    await s.add(v.id);
    expect(okCart(await s.apply(c.code))).toMatchObject({ discount: 105_000, shipping: 9_900, total: 9_900 });
    const r = await s.checkout();
    if (!r.body.ok) throw new Error(r.body.error);
    expect(await orderOf(r.body.orderNumber)).toMatchObject({ discountTotal: 105_000, taxTotal: 0, shippingTotal: 9_900, grandTotal: 9_900 });
  });

  it('category-limited: applies to subcategories, not to other categories', async () => {
    const c = await coupon({ value: 1000, categoryIds: [parentCat] });
    const puffer = await variant({ price: 300_000, categoryId: childCat });
    const tee = await variant({ price: 100_000, categoryId: otherCat });
    const s = new Shopper();
    await s.add(tee.id);
    expect(await s.apply(c.code)).toMatchObject({ status: 422, body: { ok: false, error: expect.stringMatching(/doesn’t apply to the items in your bag/) } });
    await s.add(puffer.id);
    const cart = okCart(await s.apply(c.code));
    expect(cart.discount).toBe(30_000); // 10% of the puffer only
  });

  it('exclude items already on sale', async () => {
    const c = await coupon({ value: 1000, excludeDiscounted: true });
    const sale = await variant({ price: 80_000, mrp: 100_000 });
    const s = new Shopper();
    await s.add(sale.id);
    expect((await s.apply(c.code)).body).toMatchObject({ ok: false, error: expect.stringMatching(/already on sale/) });
  });
});

describe('rules and messages', () => {
  it('unknown, paused, not started, expired, minimum not met', async () => {
    const v = await variant({ price: 100_000 });
    const s = new Shopper();
    await s.add(v.id);
    const msg = async (code: string) => ((await s.apply(code)).body as { error?: string }).error;
    expect(await msg('NOPE-NOT-REAL')).toMatch(/don’t recognise/);
    expect(await msg((await coupon({ isActive: false })).code)).toMatch(/isn’t active/);
    expect(await msg((await coupon({ startsAt: new Date(Date.now() + 86_400_000) })).code)).toMatch(/starts on/);
    expect(await msg((await coupon({ endsAt: new Date(Date.now() - 1000) })).code)).toMatch(/expired on/);
    expect(await msg((await coupon({ minOrderTotal: 150_000 })).code)).toMatch(/Add ₹500 more/);
    expect(okCart(await s.cart()).coupon).toBeNull(); // nothing was applied
  });

  it('a coupon that expires after it was applied is removed, with a notice', async () => {
    const c = await coupon({});
    const v = await variant();
    const s = new Shopper();
    await s.add(v.id);
    okCart(await s.apply(c.code));
    await db.coupon.update({ where: { id: c.id }, data: { endsAt: new Date(Date.now() - 1000) } });
    const cart = okCart(await s.cart());
    expect(cart.coupon).toBeNull();
    expect(cart.couponNotice).toMatch(/We removed your coupon: .*expired/);
    expect(okCart(await s.cart()).couponNotice).toBeNull(); // said once
  });

  it('the coupon is checked again when the order is placed (paused in between → refused, bag cleared)', async () => {
    const c = await coupon({});
    const v = await variant();
    const s = new Shopper();
    await s.add(v.id);
    okCart(await s.apply(c.code));
    const q = await s.quote();
    await db.coupon.update({ where: { id: c.id }, data: { isActive: false } });
    const res = await orderRoute.POST(
      new NextRequest('http://localhost/api/checkout/create-order', {
        method: 'POST',
        headers: { host: 'localhost', origin: 'http://localhost', 'x-forwarded-for': s.ip, 'content-type': 'application/json', cookie: `${CART_COOKIE}=${s.cookie}` },
        body: JSON.stringify({ idempotencyKey: randomUUID(), quoteFingerprint: q.ok ? q.quote.fingerprint : '', contact: { email: s.email, phone: '9876543210' }, address }),
      }),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'COUPON', error: expect.stringMatching(/isn’t active/) });
    expect(okCart(await s.cart()).coupon).toBeNull();
  });

  it('per-customer limit, by guest email (paid and still-held orders both count)', async () => {
    const c = await coupon({ perUserLimit: 1 });
    const v = await variant();
    const first = new Shopper();
    await first.add(v.id);
    okCart(await first.apply(c.code));
    const r1 = await first.checkout();
    if (!r1.body.ok) throw new Error(r1.body.error);

    // Same email, another bag, while the first order is still unpaid: already used (held).
    const again = new Shopper();
    again.email = first.email;
    await again.add(v.id);
    okCart(await again.apply(c.code)); // a guest bag has no email yet: accepted with a note…
    expect(okCart(await again.cart()).coupon?.note).toMatch(/confirm this coupon at checkout/);
    const r2 = await again.checkout(); // …and refused once the email is known
    expect(r2.body).toMatchObject({ ok: false, code: 'COUPON', error: expect.stringMatching(/already used/) });

    // After paying, still used.
    await pay(r1.body.orderNumber);
    await again.add(v.id);
    okCart(await again.apply(c.code));
    expect((await again.checkout()).body).toMatchObject({ ok: false, code: 'COUPON' });
  });

  it('per-customer limit by account; first order only', async () => {
    const user = await createUser({ verified: true });
    signInAs(user);
    const first = await coupon({ firstOrderOnly: true });
    const v = await variant();
    const s = new Shopper();
    await s.add(v.id);
    okCart(await s.apply(first.code));
    const r = await s.checkout();
    if (!r.body.ok) throw new Error(r.body.error);
    await pay(r.body.orderNumber);
    await s.add(v.id);
    expect((await s.apply(first.code)).body).toMatchObject({ ok: false, error: expect.stringMatching(/only for your first order/) });
  });
});

describe('usage limits and reservations', () => {
  it('two shoppers racing for the last use: exactly one gets it', async () => {
    const c = await coupon({ usageLimit: 1 });
    const v = await variant();
    const [a, b] = [new Shopper(), new Shopper()];
    for (const s of [a, b]) {
      await s.add(v.id);
      okCart(await s.apply(c.code)); // both may apply it in their bag…
    }
    const [qa, qb] = await Promise.all([a.quote(), b.quote()]);
    const place = (s: Shopper, q: QuoteResponse) =>
      orderRoute.POST(
        new NextRequest('http://localhost/api/checkout/create-order', {
          method: 'POST',
          headers: { host: 'localhost', origin: 'http://localhost', 'x-forwarded-for': s.ip, 'content-type': 'application/json', cookie: `${CART_COOKIE}=${s.cookie}` },
          body: JSON.stringify({ idempotencyKey: randomUUID(), quoteFingerprint: q.ok ? q.quote.fingerprint : '', contact: { email: s.email, phone: '9876543210' }, address }),
        }),
      ).then(async (res) => (await res.json()) as CreateOrderResponse);
    const results = await Promise.all([place(a, qa), place(b, qb)]); // …but only one order can hold it
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ code: 'COUPON', error: expect.stringMatching(/fully used/) });
    expect(await db.order.count({ where: { couponId: c.id } })).toBe(1);
  });

  it('a held use is released when the unpaid order expires or is cancelled', async () => {
    const c = await coupon({ usageLimit: 1 });
    const v = await variant();
    const a = new Shopper();
    await a.add(v.id);
    okCart(await a.apply(c.code));
    const r = await a.checkout();
    if (!r.body.ok) throw new Error(r.body.error);

    const b = new Shopper();
    await b.add(v.id);
    expect((await b.apply(c.code)).body).toMatchObject({ ok: false, error: expect.stringMatching(/fully used/) });

    // Payment window passes: the use is free again (even before the job tidies up)…
    await db.order.update({ where: { orderNumber: r.body.orderNumber }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(okCart(await b.apply(c.code)).coupon?.code).toBe(c.code);
    await b.remove();
    // …and stays free once the order is released.
    const o = await orderOf(r.body.orderNumber);
    await db.$transaction((tx) => releasePendingOrder(tx, o.id, 'expired', 'EXPIRED'));
    expect(okCart(await b.apply(c.code)).coupon?.code).toBe(c.code);
  });
});

describe('database guard', () => {
  it('an order whose line discounts don’t add up to its discount can’t be saved', async () => {
    const v = await variant();
    await expect(
      db.order.create({
        data: {
          orderNumber: `WEB-2019-${String(Math.floor(Math.random() * 900000) + 100000)}`,
          email: `x@${tag}.example.com`,
          phone: '9876543210',
          subtotal: 100_000,
          discountTotal: 10_000,
          grandTotal: 90_000,
          shippingAddress: address,
          billingAddress: address,
          items: { create: { variantId: v.id, productName: 'x', sku: v.sku, size: 'M', colorName: 'Black', unitPrice: 100_000, quantity: 1, lineTotal: 100_000, discountAmount: 9_999, gstRate: 500, gstAmount: 0 } },
        },
      }),
    ).rejects.toThrow(/discountTotal|check/i);
  });
});

describe('admin', () => {
  const form = (over: Partial<import('../../src/server/coupons/admin').CouponFormValues> = {}) => ({ ...couponAdmin.EMPTY_COUPON_FORM, code: `${tag}A${++n}`.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20), value: '10', ...over });

  it('only ADMIN can manage coupons', async () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(form())) if (typeof v === 'string') fd.set(k, v);
    for (const role of ['STAFF', 'CUSTOMER'] as const) {
      signInAs(await createUser({ role }));
      expect(await couponActions.saveCouponAction({}, fd)).toMatchObject({ ok: false });
    }
  });

  it('validates, keeps codes unique whatever the case, audits, and archives instead of deleting a used coupon', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    expect(await couponAdmin.saveCoupon(admin, null, form({ value: '120' }))).toMatchObject({ ok: false, errors: { value: expect.any(String) } });
    expect(await couponAdmin.saveCoupon(admin, null, form({ type: 'FLAT', value: '100', maxDiscount: '50' }))).toMatchObject({ ok: false, errors: { maxDiscount: expect.any(String) } });
    expect(await couponAdmin.saveCoupon(admin, null, form({ startsAt: '2026-12-20T10:00', endsAt: '2026-12-19T10:00' }))).toMatchObject({ ok: false, errors: { endsAt: expect.any(String) } });

    const f = form();
    const created = await couponAdmin.saveCoupon(admin, null, f);
    if (!created.ok) throw new Error(created.message);
    expect(await couponAdmin.saveCoupon(admin, null, { ...f, code: f.code.toLowerCase() })).toMatchObject({ ok: false, errors: { code: expect.stringMatching(/already/) } });
    expect(await db.auditLog.count({ where: { entityId: created.id, action: 'coupon.create' } })).toBe(1);

    // Stale form → conflict.
    expect(await couponAdmin.saveCoupon(admin, created.id, f, new Date(0).toISOString())).toMatchObject({ ok: false, conflict: true });

    // Unused → deleted.
    const deleted = await couponAdmin.deleteCoupon(admin, created.id);
    expect(deleted.ok).toBe(true);
    expect(deleted.archived).toBeUndefined();
    expect(await db.coupon.count({ where: { id: created.id } })).toBe(0);

    // Used by an order → archived, and no longer applies.
    const c = await coupon({});
    const v = await variant();
    const s = new Shopper();
    await s.add(v.id);
    okCart(await s.apply(c.code));
    const r = await s.checkout();
    if (!r.body.ok) throw new Error(r.body.error);
    expect(await couponAdmin.deleteCoupon(admin, c.id)).toMatchObject({ ok: true, archived: true });
    const other = new Shopper();
    await other.add(v.id);
    expect((await other.apply(c.code)).body).toMatchObject({ ok: false, error: expect.stringMatching(/don’t recognise/) });
  });
});
