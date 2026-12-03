import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/lib/db';
import { setGateway, type PaymentGateway } from '../../src/server/payments/razorpay';
import { cleanup, createUser } from '../auth/helpers';

// Returns and size exchanges: window and final-sale rules, duplicate requests, the stock effects of both
// paths, the refund limit, and the order's status and history.

vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (fn: () => unknown) => fn }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': `ret-test-${Math.random()}` }) }));

const { setEmailService } = await import('../../src/server/email');
const { createReturnRequest, returnOptions } = await import('../../src/server/returns/returns');
const ret = await import('../../src/server/returns/admin');
const { guestOrderToken, hashToken } = await import('../../src/server/orders/access');

const RUN = randomUUID().slice(0, 8);
const tag = `ret-${RUN}`;
let categoryId = '';
let finalCategoryId = '';
let colorId = '';
let n = 0;
let refundCalls: number[] = [];
setEmailService({ async send() {} });
setGateway({
  createOrder: async () => {
    throw new Error('not used');
  },
  fetchPayment: async () => {
    throw new Error('not used');
  },
  fetchOrderPayments: async () => [],
  capturePayment: async () => {
    throw new Error('not used');
  },
  createRefund: async (paymentId, amount) => {
    refundCalls.push(amount);
    return { id: `rfnd_${randomUUID().slice(0, 12)}`, payment_id: paymentId, amount, status: 'processed' };
  },
} satisfies PaymentGateway);

/** A product with sizes M (bought) and L (for exchanges), and the stock each has. */
async function product(opts: { stockM?: number; stockL?: number; nonReturnable?: boolean; categoryId?: string } = {}) {
  const p = await db.product.create({
    data: {
      name: `Return Tee ${++n}`,
      slug: `${tag}-${n}`,
      categoryId: opts.categoryId ?? categoryId,
      status: 'PUBLISHED',
      sizeGuideNote: 'x',
      hsnCode: '6109',
      nonReturnable: opts.nonReturnable ?? false,
      variants: {
        create: [
          { sku: `${tag}-${n}-M`.toUpperCase(), size: 'M', colorId, price: 100_000, mrp: 100_000, stock: opts.stockM ?? 10 },
          { sku: `${tag}-${n}-L`.toUpperCase(), size: 'L', colorId, price: 100_000, mrp: 100_000, stock: opts.stockL ?? 5 },
        ],
      },
    },
    include: { variants: { orderBy: { size: 'desc' } } }, // M, L
  });
  return { product: p, M: p.variants.find((v) => v.size === 'M')!, L: p.variants.find((v) => v.size === 'L')! };
}

const address = { fullName: 'Ravi Kumar', phone: '9876543210', line1: '1 Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };

/** A delivered, paid guest order: qty units of `variantId` at ₹1,000 (5% GST included), ₹99 shipping. */
async function deliveredOrder(variantId: string, sku: string, qty = 2, opts: { deliveredDaysAgo?: number; status?: 'DELIVERED' | 'SHIPPED'; discount?: number } = {}) {
  const line = 100_000 * qty;
  const discount = opts.discount ?? 0;
  const net = line - discount;
  const taxable = Math.round((net * 10000) / 10500);
  const gst = net - taxable;
  const cgst = Math.floor(gst / 2);
  const total = net + 9_900;
  const o = await db.order.create({
    data: {
      orderNumber: `WEB-2026-${String(500000 + ++n + Math.floor(Math.random() * 90000)).padStart(6, '0')}`,
      email: `${tag}@example.com`.toLowerCase(),
      phone: '9876543210',
      status: opts.status ?? 'DELIVERED',
      subtotal: line,
      discountTotal: discount,
      shippingTotal: 9_900,
      grandTotal: total,
      taxableTotal: taxable,
      taxTotal: gst,
      cgstTotal: cgst,
      sgstTotal: gst - cgst,
      placeOfSupply: 'Karnataka',
      paidAt: new Date(Date.now() - 10 * 86_400_000),
      deliveredAt: opts.status === 'SHIPPED' ? null : new Date(Date.now() - (opts.deliveredDaysAgo ?? 1) * 86_400_000),
      shippingAddress: address,
      billingAddress: address,
      items: { create: { variantId, productName: 'Return Tee', sku, size: 'M', colorName: 'Black', unitPrice: 100_000, quantity: qty, lineTotal: line, discountAmount: discount, gstRate: 500, gstAmount: gst, taxableValue: taxable, cgstAmount: cgst, sgstAmount: gst - cgst } },
      statusHistory: { create: { toStatus: opts.status ?? 'DELIVERED' } },
      payments: { create: { status: 'CAPTURED', amount: total, razorpayPaymentId: `pay_${randomUUID().slice(0, 14)}`, capturedAt: new Date() } },
    },
    include: { items: true },
  });
  await db.order.update({ where: { id: o.id }, data: { guestAccessHash: hashToken(guestOrderToken(o.id)) } });
  return { order: o, item: o.items[0]!, viewer: { userId: null, token: guestOrderToken(o.id) } };
}

const stockOf = (id: string) => db.productVariant.findUniqueOrThrow({ where: { id }, select: { stock: true, reservedStock: true } });
const req = async (viewer: { userId: string | null; token: string | null }, body: Record<string, unknown>) => createReturnRequest(viewer, { reason: 'wrong_size', ...body });
const returnByNumber = (number: string) => db.returnRequest.findUniqueOrThrow({ where: { number }, include: { items: true } });

let admin: Awaited<ReturnType<typeof createUser>>;
let staff: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `Returns ${RUN}`, slug: `${tag}-cat` } })).id;
  const parent = await db.category.create({ data: { name: `Final ${RUN}`, slug: `${tag}-final`, nonReturnable: true } });
  finalCategoryId = (await db.category.create({ data: { name: `Final child ${RUN}`, slug: `${tag}-final-child`, parentId: parent.id } })).id;
  colorId = (await db.color.create({ data: { name: `RetBlack${RUN}`, hex: '#111111' } })).id;
  admin = await createUser({ role: 'ADMIN' });
  staff = await createUser({ role: 'STAFF' });
  await db.setting.upsert({ where: { key: 'returns.refundShipping' }, create: { key: 'returns.refundShipping', value: false }, update: { value: false } });
});

beforeEach(() => {
  refundCalls = [];
});

afterAll(async () => {
  setGateway(null);
  // Everything this file created, in any run (product slugs start with "ret-"), in dependency order.
  const products = await db.product.findMany({ where: { slug: { startsWith: 'ret-' } }, select: { id: true, variants: { select: { id: true } } } });
  const vids = products.flatMap((p) => p.variants.map((v) => v.id));
  const orders = await db.order.findMany({ where: { items: { some: { variantId: { in: vids } } } }, select: { id: true, kind: true } });
  const ids = orders.map((o) => o.id);
  const exchangeIds = orders.filter((o) => o.kind === 'EXCHANGE').map((o) => o.id);
  const returns = await db.returnRequest.findMany({ where: { orderId: { in: ids } }, select: { id: true } });
  const rids = returns.map((r) => r.id);
  await db.emailLog.deleteMany({ where: { recipient: { startsWith: 'ret-' } } });
  await db.auditLog.deleteMany({ where: { entityId: { in: [...rids, ...ids] } } });
  // Replacement orders point at their returns: remove them first.
  await db.orderStatusHistory.deleteMany({ where: { orderId: { in: exchangeIds } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: exchangeIds } } });
  await db.order.deleteMany({ where: { id: { in: exchangeIds } } });
  await db.returnItem.deleteMany({ where: { returnRequestId: { in: rids } } });
  await db.returnRequest.deleteMany({ where: { id: { in: rids } } });
  await db.paymentIssue.deleteMany({ where: { orderId: { in: ids } } });
  await db.refund.deleteMany({ where: { orderId: { in: ids } } });
  await db.payment.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderStatusHistory.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: ids } } });
  await db.order.deleteMany({ where: { id: { in: ids } } });
  await db.stockMovement.deleteMany({ where: { variantId: { in: vids } } });
  await db.product.deleteMany({ where: { id: { in: products.map((p) => p.id) } } });
  await db.category.deleteMany({ where: { slug: { startsWith: 'ret-' }, parentId: { not: null } } });
  await db.category.deleteMany({ where: { slug: { startsWith: 'ret-' } } });
  await db.color.deleteMany({ where: { name: { startsWith: 'RetBlack' } } });
  await db.setting.deleteMany({ where: { key: 'returns.refundShipping' } });
  await cleanup();
});

describe('who and when', () => {
  it('only inside the window, only once delivered, only the order’s own viewer', async () => {
    const { M } = await product();
    const inWindow = await deliveredOrder(M.id, M.sku, 1, { deliveredDaysAgo: 6 });
    const late = await deliveredOrder(M.id, M.sku, 1, { deliveredDaysAgo: 9 });
    const notYet = await deliveredOrder(M.id, M.sku, 1, { status: 'SHIPPED' });
    const item = (o: typeof inWindow) => [{ orderItemId: o.item.id, quantity: 1 }];

    expect(await req(late.viewer, { orderNumber: late.order.orderNumber, type: 'REFUND', items: item(late) })).toMatchObject({ ok: false, status: 409, message: expect.stringMatching(/window .* has closed/) });
    expect(await req(notYet.viewer, { orderNumber: notYet.order.orderNumber, type: 'REFUND', items: item(notYet) })).toMatchObject({ ok: false, status: 409, message: expect.stringMatching(/delivered/) });
    // Another order's link doesn't open this one.
    expect(await req(late.viewer, { orderNumber: inWindow.order.orderNumber, type: 'REFUND', items: item(inWindow) })).toMatchObject({ ok: false, status: 404 });
    expect(await returnOptions(inWindow.order.orderNumber, { userId: null, token: null })).toBeNull();
    expect(await req(inWindow.viewer, { orderNumber: inWindow.order.orderNumber, type: 'REFUND', items: item(inWindow), price: 1 })).toMatchObject({ ok: false, status: 400 });
    expect(await req(inWindow.viewer, { orderNumber: inWindow.order.orderNumber, type: 'REFUND', items: item(inWindow) })).toMatchObject({ ok: true, number: expect.stringMatching(/^RET-\d{4}-\d{6}$/) });

    const o = await db.order.findUniqueOrThrow({ where: { id: inWindow.order.id }, include: { statusHistory: { orderBy: { createdAt: 'asc' } } } });
    expect(o.status).toBe('RETURN_REQUESTED');
    expect(o.statusHistory.at(-1)).toMatchObject({ fromStatus: 'DELIVERED', toStatus: 'RETURN_REQUESTED' });
  });

  it('final-sale products and categories (including subcategories) can’t be returned', async () => {
    const own = await product({ nonReturnable: true });
    const inCat = await product({ categoryId: finalCategoryId });
    for (const { M } of [own, inCat]) {
      const d = await deliveredOrder(M.id, M.sku, 1);
      expect(await req(d.viewer, { orderNumber: d.order.orderNumber, type: 'REFUND', items: [{ orderItemId: d.item.id, quantity: 1 }] })).toMatchObject({ ok: false, message: expect.stringMatching(/final sale/) });
      const options = await returnOptions(d.order.orderNumber, d.viewer);
      expect(options?.items[0]).toMatchObject({ finalSale: true });
      expect(options?.open).toBe(false);
    }
  });
});

describe('duplicates and partial returns', () => {
  it('a second request for the same units is blocked; partial returns add up exactly', async () => {
    const { M } = await product();
    const d = await deliveredOrder(M.id, M.sku, 3, { discount: 12_345 });
    const body = (q: number) => ({ orderNumber: d.order.orderNumber, type: 'REFUND', items: [{ orderItemId: d.item.id, quantity: q }] });
    const first = await req(d.viewer, body(1));
    expect(first.ok).toBe(true);
    expect(await req(d.viewer, body(3))).toMatchObject({ ok: false, message: expect.stringMatching(/at most 2 more/) });
    const second = await req(d.viewer, body(2));
    expect(second.ok).toBe(true);
    expect(await req(d.viewer, body(1))).toMatchObject({ ok: false, message: expect.stringMatching(/already in a return request/) });

    const rows = await db.returnItem.findMany({ where: { orderItemId: d.item.id } });
    expect(rows.reduce((s, r) => s + r.value, 0)).toBe(d.item.lineTotal - d.item.discountAmount); // exactly what was paid for the 3 units
  });

  it('two requests sent at the same moment: only one gets the units', async () => {
    const { M } = await product();
    const d = await deliveredOrder(M.id, M.sku, 1);
    const body = { orderNumber: d.order.orderNumber, type: 'REFUND', items: [{ orderItemId: d.item.id, quantity: 1 }] };
    const results = await Promise.all([req(d.viewer, body), req(d.viewer, body), req(d.viewer, body)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it('a rejected request frees its units; all rejected → the order goes back to DELIVERED', async () => {
    const { M } = await product();
    const d = await deliveredOrder(M.id, M.sku, 1);
    const body = { orderNumber: d.order.orderNumber, type: 'REFUND', items: [{ orderItemId: d.item.id, quantity: 1 }] };
    const r = await req(d.viewer, body);
    if (!r.ok) throw new Error(r.message);
    const row = await returnByNumber(r.number);
    expect(await ret.rejectReturn(staff, { id: row.id, reason: 'no' })).toMatchObject({ ok: false, field: 'reason' });
    expect(await ret.rejectReturn(staff, { id: row.id, reason: 'Worn and washed, sorry.' })).toMatchObject({ ok: true });
    expect((await db.order.findUniqueOrThrow({ where: { id: d.order.id } })).status).toBe('DELIVERED');
    expect((await req(d.viewer, body)).ok).toBe(true);
  });
});

describe('refund path', () => {
  it('approve → receive (restock / write-off) → refund the items’ value only, ADMIN only, once', async () => {
    const { M } = await product({ stockM: 10 });
    const d = await deliveredOrder(M.id, M.sku, 2);
    const r = await req(d.viewer, { orderNumber: d.order.orderNumber, type: 'REFUND', items: [{ orderItemId: d.item.id, quantity: 2 }] });
    if (!r.ok) throw new Error(r.message);
    const row = await returnByNumber(r.number);

    expect(await ret.receiveReturn(staff, { id: row.id, items: [{ id: row.items[0]!.id, outcome: 'RESTOCK' }] })).toMatchObject({ ok: false, message: /Approve/ });
    expect(await ret.approveReturn(staff, { id: row.id, method: 'PICKUP', courierName: 'Delhivery', trackingNumber: 'pk12345' })).toMatchObject({ ok: true });
    expect(await ret.approveReturn(staff, { id: row.id, method: 'PICKUP' })).toMatchObject({ ok: false, status: 409 });
    expect(await ret.receiveReturn(staff, { id: row.id, items: [{ id: row.items[0]!.id, outcome: 'WRITE_OFF', note: 'Torn seam' }] })).toMatchObject({ ok: true });

    // Written off: back in (RETURN) and out again (DAMAGED), so stock is unchanged and both are recorded.
    expect(await stockOf(M.id)).toEqual({ stock: 10, reservedStock: 0 });
    const moves = await db.stockMovement.findMany({ where: { refId: row.id }, orderBy: { createdAt: 'asc' } });
    expect(moves.map((m) => [m.reason, m.change])).toEqual([
      ['RETURN', 2],
      ['DAMAGED', -2],
    ]);
    expect((await db.order.findUniqueOrThrow({ where: { id: d.order.id } })).status).toBe('RETURNED');

    // Refund: STAFF can't; ADMIN refunds exactly the items' paid value (no shipping by default).
    expect(await ret.refundReturn(staff, { id: row.id, idempotencyKey: randomUUID() })).toMatchObject({ ok: false, status: 403 });
    expect(await ret.refundReturn(admin, { id: row.id, idempotencyKey: randomUUID() })).toMatchObject({ ok: true });
    expect(refundCalls).toEqual([200_000]);
    expect(await db.returnRequest.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: 'REFUNDED', refundAmount: 200_000, refundShipping: false });
    expect(await ret.refundReturn(admin, { id: row.id, idempotencyKey: randomUUID() })).toMatchObject({ ok: false, message: /already refunded/ });
    expect(refundCalls).toHaveLength(1);
    // Shipping (₹99) wasn't refunded, so the payment isn't fully refunded and the order stays RETURNED.
    expect((await db.order.findUniqueOrThrow({ where: { id: d.order.id } })).status).toBe('RETURNED');
  });

  it('restock puts units back; shipping is refunded only when configured and everything came back', async () => {
    await db.setting.update({ where: { key: 'returns.refundShipping' }, data: { value: true } });
    try {
      const { M } = await product({ stockM: 10 });
      const d = await deliveredOrder(M.id, M.sku, 1);
      const r = await req(d.viewer, { orderNumber: d.order.orderNumber, type: 'REFUND', items: [{ orderItemId: d.item.id, quantity: 1 }] });
      if (!r.ok) throw new Error(r.message);
      const row = await returnByNumber(r.number);
      await ret.approveReturn(staff, { id: row.id, method: 'CUSTOMER_SHIPS' });
      await ret.receiveReturn(staff, { id: row.id, items: [{ id: row.items[0]!.id, outcome: 'RESTOCK' }] });
      expect(await stockOf(M.id)).toEqual({ stock: 11, reservedStock: 0 });
      expect(await ret.refundReturn(admin, { id: row.id, idempotencyKey: randomUUID() })).toMatchObject({ ok: true });
      expect(refundCalls).toEqual([100_000 + 9_900]);
      // Everything refunded (items + shipping = what was paid) → the order is REFUNDED.
      expect((await db.order.findUniqueOrThrow({ where: { id: d.order.id } })).status).toBe('REFUNDED');
    } finally {
      await db.setting.update({ where: { key: 'returns.refundShipping' }, data: { value: false } });
    }
  });

  it('never more than is left on the payment', async () => {
    const { M } = await product();
    const d = await deliveredOrder(M.id, M.sku, 1);
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: d.order.id } });
    await db.refund.create({ data: { paymentId: pay.id, orderId: d.order.id, amount: d.order.grandTotal - 50_000, status: 'PROCESSED', processedAt: new Date() } });
    const r = await req(d.viewer, { orderNumber: d.order.orderNumber, type: 'REFUND', items: [{ orderItemId: d.item.id, quantity: 1 }] });
    if (!r.ok) throw new Error(r.message);
    const row = await returnByNumber(r.number);
    await ret.approveReturn(staff, { id: row.id, method: 'CUSTOMER_SHIPS' });
    await ret.receiveReturn(staff, { id: row.id, items: [{ id: row.items[0]!.id, outcome: 'RESTOCK' }] });
    expect(await ret.refundReturn(admin, { id: row.id, idempotencyKey: randomUUID() })).toMatchObject({ ok: false, message: /Only .* is left/ });
    expect(refundCalls).toEqual([]);
  });
});

describe('exchange path', () => {
  it('approval reserves the new size; receipt restocks the original and creates a zero-value replacement order', async () => {
    const { M, L } = await product({ stockM: 10, stockL: 3 });
    const d = await deliveredOrder(M.id, M.sku, 1);
    const options = await returnOptions(d.order.orderNumber, d.viewer);
    expect(options?.items[0]?.exchangeSizes.map((s) => s.size)).toEqual(['L']);

    const r = await req(d.viewer, { orderNumber: d.order.orderNumber, type: 'EXCHANGE', reason: 'wrong_size', items: [{ orderItemId: d.item.id, quantity: 1, exchangeVariantId: L.id }] });
    if (!r.ok) throw new Error(r.message);
    const row = await returnByNumber(r.number);
    expect(await stockOf(L.id)).toEqual({ stock: 3, reservedStock: 0 }); // not held until approved

    await ret.approveReturn(staff, { id: row.id, method: 'CUSTOMER_SHIPS' });
    expect(await stockOf(L.id)).toEqual({ stock: 3, reservedStock: 1 }); // held: nobody else can buy it

    await ret.receiveReturn(staff, { id: row.id, items: [{ id: row.items[0]!.id, outcome: 'RESTOCK' }] });
    expect(await stockOf(M.id)).toEqual({ stock: 11, reservedStock: 0 }); // original back in stock
    expect(await stockOf(L.id)).toEqual({ stock: 2, reservedStock: 0 }); // new size taken
    const back = await db.returnRequest.findUniqueOrThrow({ where: { id: row.id }, include: { exchangeOrder: { include: { items: true } } } });
    expect(back.status).toBe('EXCHANGED');
    expect(back.exchangeOrder).toMatchObject({ kind: 'EXCHANGE', status: 'PROCESSING', grandTotal: 0, paidAt: null });
    expect(back.exchangeOrder!.items).toEqual([expect.objectContaining({ variantId: L.id, quantity: 1, unitPrice: 0 })]);
    const moves = await db.stockMovement.findMany({ where: { variantId: L.id }, orderBy: { createdAt: 'asc' } });
    expect(moves.map((m) => [m.reason, m.change])).toEqual([
      ['RESERVE', 1],
      ['SALE', -1],
    ]);
    expect(await ret.closeReturn(staff, { id: row.id })).toMatchObject({ ok: true });
  });

  it('the new size sold out before approval → refused; switching to a refund works; rejecting an approved exchange frees the size', async () => {
    const { M, L } = await product({ stockM: 10, stockL: 1 });
    const a = await deliveredOrder(M.id, M.sku, 1);
    const b = await deliveredOrder(M.id, M.sku, 1);
    const ask = async (d: typeof a) => {
      const r = await req(d.viewer, { orderNumber: d.order.orderNumber, type: 'EXCHANGE', items: [{ orderItemId: d.item.id, quantity: 1, exchangeVariantId: L.id }] });
      if (!r.ok) throw new Error(r.message);
      return returnByNumber(r.number);
    };
    const ra = await ask(a);
    const rb = await ask(b); // both asked while 1 was in stock
    expect(await ret.approveReturn(staff, { id: ra.id, method: 'CUSTOMER_SHIPS' })).toMatchObject({ ok: true });
    expect(await ret.approveReturn(staff, { id: rb.id, method: 'CUSTOMER_SHIPS' })).toMatchObject({ ok: false, message: /sold out/ });
    expect(await ret.switchToRefund(staff, { id: rb.id })).toMatchObject({ ok: true });
    expect(await db.returnRequest.findUniqueOrThrow({ where: { id: rb.id } })).toMatchObject({ type: 'REFUND', status: 'REQUESTED' });

    // Customers can't ask for a size that's all held.
    const c = await deliveredOrder(M.id, M.sku, 1);
    expect((await returnOptions(c.order.orderNumber, c.viewer))?.items[0]?.exchangeSizes).toEqual([]);

    expect(await ret.rejectReturn(staff, { id: ra.id, reason: 'The original never arrived.' })).toMatchObject({ ok: true });
    expect(await stockOf(L.id)).toEqual({ stock: 1, reservedStock: 0 });
  });
});
