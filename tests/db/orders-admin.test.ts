import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import { db } from '../../src/lib/db';
import { setGateway, type PaymentGateway, type RzpPayment } from '../../src/server/payments/razorpay';
import { cleanup, createUser } from '../auth/helpers';

// Admin order management: the status function (transitions, permissions, stale forms, tracking), cancelling
// with restock, refunds and their server-side limits, invoices (unique numbers, seller snapshot) and who may
// download an invoice.

let session: Session | null = null;
vi.mock('@/auth', () => ({ auth: async () => session, signOut: async () => {} }));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (fn: () => unknown) => fn }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': `om-test-${Math.random()}` }) }));

const { adminChangeOrderStatus, updateTracking, addOrderNote, exportOrdersCsv, parseOrderListQuery, listOrders } = await import('../../src/server/orders/admin');
const { issueRefund, rejectRefundRequest, refundableFor } = await import('../../src/server/payments/admin-refund');
const { markOrderPaid } = await import('../../src/server/payments/mark-paid');
const { guestOrderToken, hashToken } = await import('../../src/server/orders/access');
const customerInvoice = await import('../../src/app/api/orders/[orderNumber]/invoice/route');
const adminInvoice = await import('../../src/app/api/admin/orders/[orderNumber]/invoice/route');
const actions = await import('../../src/app/admin/orders/actions');

const RUN = randomUUID().slice(0, 8);
const tag = `om-${RUN}`;
let categoryId = '';
let colorId = '';
let n = 0;

let refundCalls: { paymentId: string; amount: number }[] = [];
let refundFails = false;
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
    if (refundFails) throw new Error('gateway down');
    refundCalls.push({ paymentId, amount });
    return { id: `rfnd_${randomUUID().slice(0, 12)}`, payment_id: paymentId, amount, status: 'processed' };
  },
} satisfies PaymentGateway);

async function variant(stock = 10) {
  const p = await db.product.create({
    data: { name: `OM Tee ${++n}`, slug: `${tag}-${n}`, categoryId, status: 'PUBLISHED', sizeGuideNote: 'x', hsnCode: '6109', variants: { create: { sku: `${tag}-${n}`, size: 'M', colorId, price: 100_000, mrp: 150_000, stock } } },
    include: { variants: true },
  });
  return p.variants[0]!;
}

const address = { fullName: 'Asha Rao', phone: '9876543210', line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
const orderNumber = () => `WEB-2026-${String(800000 + ++n + Math.floor(Math.random() * 90000)).padStart(6, '0')}`;

type St = 'PENDING' | 'PAID' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED';
/** An order with matching stock books and, once paid, a captured Razorpay payment for the full amount. */
async function order(status: St, opts: { qty?: number; userId?: string | null; guestToken?: boolean } = {}) {
  const qty = opts.qty ?? 2;
  const v = await variant(10);
  if (status === 'PENDING') await db.productVariant.update({ where: { id: v.id }, data: { reservedStock: qty } });
  else await db.productVariant.update({ where: { id: v.id }, data: { stock: 10 - qty } });
  const total = 100_000 * qty;
  const o = await db.order.create({
    data: {
      orderNumber: orderNumber(),
      userId: opts.userId ?? null,
      email: `om-${RUN}@example.com`,
      phone: '9876543210',
      status,
      subtotal: total,
      grandTotal: total,
      taxTotal: 9524 * qty,
      cgstTotal: 4762 * qty,
      sgstTotal: 4762 * qty,
      taxableTotal: total - 9524 * qty,
      placeOfSupply: 'Karnataka',
      expiresAt: new Date(Date.now() + 30 * 60_000),
      shippingAddress: address,
      billingAddress: address,
      items: {
        create: { variantId: v.id, productName: 'OM Tee', sku: v.sku, size: 'M', colorName: 'Navy', hsnCode: '6109', unitPrice: 100_000, quantity: qty, lineTotal: total, gstRate: 500, gstAmount: 9524 * qty, taxableValue: total - 9524 * qty, cgstAmount: 4762 * qty, sgstAmount: 4762 * qty },
      },
      statusHistory: { create: { toStatus: status } },
      ...(status === 'PENDING' ? {} : { payments: { create: { status: 'CAPTURED', amount: total, razorpayOrderId: `order_${randomUUID().slice(0, 14)}`, razorpayPaymentId: `pay_${randomUUID().slice(0, 14)}`, capturedAt: new Date() } } }),
    },
  });
  if (opts.guestToken) await db.order.update({ where: { id: o.id }, data: { guestAccessHash: hashToken(guestOrderToken(o.id)) } });
  return { o, v };
}

const stockOf = (id: string) => db.productVariant.findUniqueOrThrow({ where: { id }, select: { stock: true, reservedStock: true } });
const fd = (obj: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(obj)) f.set(k, v);
  return f;
};
function signIn(u: { id: string; role: Session['user']['role']; sessionVersion: number } | null) {
  session = u ? { user: { id: u.id, role: u.role, email: 'x@example.com' }, sessionVersion: u.sessionVersion, expires: new Date(Date.now() + 60_000).toISOString() } : null;
}

let admin: Awaited<ReturnType<typeof createUser>>;
let staff: Awaited<ReturnType<typeof createUser>>;
let alice: Awaited<ReturnType<typeof createUser>>;
let bob: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `OM ${RUN}`, slug: `${tag}-cat` } })).id;
  colorId = (await db.color.create({ data: { name: `OMNavy${RUN}`, hex: '#1f2a44' } })).id;
  admin = await createUser({ role: 'ADMIN', verified: true });
  staff = await createUser({ role: 'STAFF', verified: true });
  alice = await createUser({ verified: true });
  bob = await createUser({ verified: true });
});

beforeEach(() => {
  session = null;
  refundCalls = [];
  refundFails = false;
});

afterAll(async () => {
  setGateway(null);
  const products = await db.product.findMany({ where: { slug: { startsWith: tag } }, select: { id: true, variants: { select: { id: true } } } });
  const vids = products.flatMap((p) => p.variants.map((v) => v.id));
  const orders = await db.order.findMany({ where: { items: { some: { variantId: { in: vids } } } }, select: { id: true } });
  const ids = orders.map((o) => o.id);
  await db.paymentIssue.deleteMany({ where: { orderId: { in: ids } } });
  await db.refund.deleteMany({ where: { orderId: { in: ids } } });
  await db.payment.deleteMany({ where: { orderId: { in: ids } } });
  await db.refundRequest.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderNote.deleteMany({ where: { orderId: { in: ids } } });
  await db.invoice.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderStatusHistory.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: ids } } });
  await db.order.deleteMany({ where: { id: { in: ids } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...ids, 'export'] }, actorId: { in: [admin.id, staff.id] } }, { entityId: { in: ids } }] } });
  await db.stockMovement.deleteMany({ where: { variantId: { in: vids } } });
  await db.product.deleteMany({ where: { id: { in: products.map((p) => p.id) } } });
  await db.category.deleteMany({ where: { id: categoryId } });
  await db.color.deleteMany({ where: { id: colorId } });
  await cleanup();
});

const as = (u: { id: string; role: 'ADMIN' | 'STAFF' | 'CUSTOMER' }) => ({ id: u.id, role: u.role });

describe('status changes', () => {
  it('walks PAID → PROCESSING → SHIPPED → DELIVERED with history and audit', async () => {
    const { o } = await order('PAID');
    expect(await adminChangeOrderStatus(as(staff), { orderNumber: o.orderNumber, from: 'PAID', to: 'PROCESSING' })).toMatchObject({ ok: true, status: 'PROCESSING' });

    // Shipping without tracking is refused.
    expect(await adminChangeOrderStatus(as(staff), { orderNumber: o.orderNumber, from: 'PROCESSING', to: 'SHIPPED' })).toMatchObject({ ok: false, status: 400, field: 'courierName' });
    expect(await adminChangeOrderStatus(as(staff), { orderNumber: o.orderNumber, from: 'PROCESSING', to: 'SHIPPED', courierName: 'Delhivery' })).toMatchObject({ ok: false, field: 'trackingNumber' });
    expect(await adminChangeOrderStatus(as(staff), { orderNumber: o.orderNumber, from: 'PROCESSING', to: 'SHIPPED', courierName: 'Delhivery', trackingNumber: 'bad awb!' })).toMatchObject({ ok: false, field: 'trackingNumber' });
    expect(await adminChangeOrderStatus(as(staff), { orderNumber: o.orderNumber, from: 'PROCESSING', to: 'SHIPPED', courierName: 'Delhivery', trackingNumber: 'awb-123456' })).toMatchObject({ ok: true });

    const shipped = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(shipped).toMatchObject({ status: 'SHIPPED', courierName: 'Delhivery', trackingNumber: 'AWB-123456' });
    expect(shipped.shippedAt).not.toBeNull();

    expect(await adminChangeOrderStatus(as(staff), { orderNumber: o.orderNumber, from: 'SHIPPED', to: 'DELIVERED' })).toMatchObject({ ok: true });
    const history = await db.orderStatusHistory.findMany({ where: { orderId: o.id }, orderBy: { createdAt: 'asc' } });
    expect(history.map((h) => h.toStatus)).toEqual(['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED']);
    expect(history.slice(1).every((h) => h.changedById === staff.id)).toBe(true);
    expect(await db.auditLog.count({ where: { entityId: o.id, action: 'order.status.change' } })).toBe(3);
  });

  it('refuses transitions not in the table, PAID/REFUNDED by hand, and stale forms', async () => {
    const { o } = await order('PAID');
    expect(await adminChangeOrderStatus(as(admin), { orderNumber: o.orderNumber, from: 'PAID', to: 'SHIPPED', courierName: 'DTDC', trackingNumber: 'X1234' })).toMatchObject({ ok: false, status: 400 });
    expect(await adminChangeOrderStatus(as(admin), { orderNumber: o.orderNumber, from: 'PAID', to: 'REFUNDED' })).toMatchObject({ ok: false, status: 400 });
    expect(await adminChangeOrderStatus(as(admin), { orderNumber: o.orderNumber, from: 'PENDING', to: 'PAID' })).toMatchObject({ ok: false, status: 400 });
    // The form said PROCESSING but the order is still PAID: someone else's view is stale.
    expect(await adminChangeOrderStatus(as(admin), { orderNumber: o.orderNumber, from: 'PROCESSING', to: 'SHIPPED', courierName: 'DTDC', trackingNumber: 'X1234' })).toMatchObject({ ok: false, status: 409 });
    expect(await adminChangeOrderStatus(as(admin), { orderNumber: 'WEB-2026-000000', from: 'PAID', to: 'PROCESSING' })).toMatchObject({ ok: false, status: 404 });
    expect(await adminChangeOrderStatus(as(admin), { orderNumber: o.orderNumber, from: 'PAID', to: 'PROCESSING', price: 1 })).toMatchObject({ ok: false, status: 400 });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PAID');
  });

  it('customers can’t change anything, even calling the service directly; the action refuses logged-out users', async () => {
    const { o } = await order('PAID');
    expect(await adminChangeOrderStatus(as(alice), { orderNumber: o.orderNumber, from: 'PAID', to: 'PROCESSING' })).toMatchObject({ ok: false, status: 403 });
    signIn(alice);
    expect(await actions.changeStatusAction({}, fd({ orderNumber: o.orderNumber, from: 'PAID', to: 'PROCESSING' }))).toMatchObject({ ok: false });
    signIn(null);
    expect(await actions.changeStatusAction({}, fd({ orderNumber: o.orderNumber, from: 'PAID', to: 'PROCESSING' }))).toMatchObject({ ok: false });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PAID');
  });

  it('tracking can be corrected after shipping (audited), not before', async () => {
    const { o } = await order('PAID');
    expect(await updateTracking(as(staff), { orderNumber: o.orderNumber, courierName: 'DTDC', trackingNumber: 'D12345' })).toMatchObject({ ok: false, status: 409 });
    await db.order.update({ where: { id: o.id }, data: { status: 'SHIPPED', courierName: 'DTDC', trackingNumber: 'D12345' } });
    expect(await updateTracking(as(staff), { orderNumber: o.orderNumber, courierName: 'Blue Dart', trackingNumber: 'bd98765' })).toMatchObject({ ok: true });
    expect(await db.order.findUniqueOrThrow({ where: { id: o.id } })).toMatchObject({ courierName: 'Blue Dart', trackingNumber: 'BD98765' });
    expect(await db.auditLog.count({ where: { entityId: o.id, action: 'order.tracking.update' } })).toBe(1);
  });
});

describe('cancelling', () => {
  it('unpaid: releases the reservation', async () => {
    const { o, v } = await order('PENDING', { qty: 3 });
    expect(await adminChangeOrderStatus(as(staff), { orderNumber: o.orderNumber, from: 'PENDING', to: 'CANCELLED', note: 'Customer called' })).toMatchObject({ ok: true });
    expect(await stockOf(v.id)).toEqual({ stock: 10, reservedStock: 0 });
    expect(await db.order.findUniqueOrThrow({ where: { id: o.id } })).toMatchObject({ status: 'CANCELLED', cancelReason: 'ADMIN' });
    expect(await db.refundRequest.count({ where: { orderId: o.id } })).toBe(0);
  });

  it('paid (STAFF): restocks with RETURN movements and opens a refund request for an admin', async () => {
    const { o, v } = await order('PROCESSING', { qty: 2 });
    const r = await adminChangeOrderStatus(as(staff), { orderNumber: o.orderNumber, from: 'PROCESSING', to: 'CANCELLED', note: 'Out of stock in warehouse' });
    expect(r).toMatchObject({ ok: true, refundRequestId: expect.any(String) });
    expect(await stockOf(v.id)).toEqual({ stock: 10, reservedStock: 0 });
    const moves = await db.stockMovement.findMany({ where: { refId: o.id } });
    expect(moves).toEqual([expect.objectContaining({ reason: 'RETURN', change: 2, createdById: staff.id })]);
    expect(await db.refundRequest.findMany({ where: { orderId: o.id } })).toEqual([expect.objectContaining({ amount: 200_000, status: 'REQUESTED', requestedById: staff.id })]);
    // STAFF can't refund now.
    const { o: o2 } = await order('PAID');
    expect(await adminChangeOrderStatus(as(staff), { orderNumber: o2.orderNumber, from: 'PAID', to: 'CANCELLED', note: 'x', refundNow: true })).toMatchObject({ ok: false, status: 403 });
  });

  it('paid (ADMIN, "refund now" via the action): cancels, restocks and refunds the full amount', async () => {
    const { o, v } = await order('PAID', { qty: 1 });
    signIn(admin);
    const r = await actions.changeStatusAction({}, fd({ orderNumber: o.orderNumber, from: 'PAID', to: 'CANCELLED', note: 'Fraud check failed', refundNow: 'on' }));
    expect(r).toMatchObject({ ok: true, message: expect.stringMatching(/Refund of ₹1,000 started/) });
    expect(refundCalls).toEqual([{ paymentId: expect.stringMatching(/^pay_/), amount: 100_000 }]);
    expect(await stockOf(v.id)).toEqual({ stock: 10, reservedStock: 0 });
    expect(await db.order.findUniqueOrThrow({ where: { id: o.id } })).toMatchObject({ status: 'REFUNDED' });
    expect(await db.refundRequest.findFirstOrThrow({ where: { orderId: o.id } })).toMatchObject({ status: 'COMPLETED', decidedById: admin.id });
  });
});

describe('refunds (ADMIN only, server-side limits)', () => {
  const key = () => randomUUID();

  it('STAFF and customers are refused', async () => {
    const { o } = await order('DELIVERED');
    for (const u of [staff, alice]) expect(await issueRefund(as(u), { orderNumber: o.orderNumber, amount: '100', reason: 'Damaged', idempotencyKey: key() })).toMatchObject({ ok: false, status: 403 });
    signIn(staff);
    expect(await actions.issueRefundAction({}, fd({ orderNumber: o.orderNumber, amount: '100', reason: 'Damaged', idempotencyKey: key() }))).toMatchObject({ ok: false });
    expect(refundCalls).toEqual([]);
  });

  it('partial refunds up to what was paid; never more; a double submit refunds once', async () => {
    const { o } = await order('DELIVERED', { qty: 2 }); // ₹2,000 paid
    const k = key();
    expect(await issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '500', reason: 'One item damaged', idempotencyKey: k })).toMatchObject({ ok: true });
    expect(await issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '500', reason: 'One item damaged', idempotencyKey: k })).toMatchObject({ ok: true, message: expect.stringMatching(/already/) });
    expect(refundCalls).toHaveLength(1);
    expect((await refundableFor(db, o.id)).total).toBe(150_000);

    expect(await issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '1500.01', reason: 'Too much', idempotencyKey: key() })).toMatchObject({ ok: false, status: 400, field: 'amount' });
    expect(await issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '0', reason: 'Zero', idempotencyKey: key() })).toMatchObject({ ok: false, field: 'amount' });
    expect(await issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '-5', reason: 'Negative', idempotencyKey: key() })).toMatchObject({ ok: false, field: 'amount' });
    expect(await issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '10', reason: 'Bad key', idempotencyKey: 'not-a-uuid' })).toMatchObject({ ok: false, status: 400 });

    // Order stays DELIVERED after a partial refund; refunding the rest moves it on only if allowed.
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('DELIVERED');
    expect(await issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '1500', reason: 'Goodwill', idempotencyKey: key() })).toMatchObject({ ok: true });
    expect((await refundableFor(db, o.id)).total).toBe(0);
    expect(await issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '1', reason: 'More', idempotencyKey: key() })).toMatchObject({ ok: false, message: expect.stringMatching(/Nothing/) });
    expect(await db.refund.aggregate({ where: { orderId: o.id }, _sum: { amount: true } })).toMatchObject({ _sum: { amount: 200_000 } });
    expect(await db.payment.findFirstOrThrow({ where: { orderId: o.id } })).toMatchObject({ status: 'REFUNDED' });
    expect(await db.auditLog.count({ where: { entityId: o.id, action: 'refund.issue' } })).toBe(2);
  });

  it('two different submits at the same moment can’t exceed the limit', async () => {
    const { o } = await order('DELIVERED', { qty: 1 }); // ₹1,000
    const results = await Promise.all([
      issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '800', reason: 'Race A', idempotencyKey: key() }),
      issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '800', reason: 'Race B', idempotencyKey: key() }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect((await db.refund.aggregate({ where: { orderId: o.id, status: { in: ['PENDING', 'PROCESSED'] } }, _sum: { amount: true } }))._sum.amount).toBe(80_000);
  });

  it('a refused gateway call leaves nothing refunded and flags a payment issue', async () => {
    const { o } = await order('DELIVERED', { qty: 1 });
    refundFails = true;
    expect(await issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '100', reason: 'Damaged', idempotencyKey: key() })).toMatchObject({ ok: false, status: 502 });
    expect((await refundableFor(db, o.id)).total).toBe(100_000);
    expect(await db.paymentIssue.count({ where: { orderId: o.id, kind: 'REFUND_FAILED' } })).toBe(1);
  });

  it('refund requests: reject with a reason (audited); approving a handled one is refused', async () => {
    const { o } = await order('PAID', { qty: 1 });
    const r = await adminChangeOrderStatus(as(staff), { orderNumber: o.orderNumber, from: 'PAID', to: 'CANCELLED', note: 'x' });
    const requestId = r.ok ? r.refundRequestId! : '';
    expect(await rejectRefundRequest(as(staff), { orderNumber: o.orderNumber, requestId, note: 'Paid back in cash' })).toMatchObject({ ok: false, status: 403 });
    expect(await rejectRefundRequest(as(admin), { orderNumber: o.orderNumber, requestId, note: 'Paid back in cash' })).toMatchObject({ ok: true });
    expect(await issueRefund(as(admin), { orderNumber: o.orderNumber, amount: '1000', reason: 'Approve', idempotencyKey: key(), requestId })).toMatchObject({ ok: false, status: 409 });
    expect(refundCalls).toEqual([]);
  });
});

describe('notes, list and export', () => {
  it('notes are saved with their author and audited', async () => {
    const { o } = await order('PAID');
    expect(await addOrderNote(as(staff), { orderNumber: o.orderNumber, body: '  ' })).toMatchObject({ ok: false });
    expect(await addOrderNote(as(staff), { orderNumber: o.orderNumber, body: 'Customer asked for gift wrap' })).toMatchObject({ ok: true });
    expect(await db.orderNote.findMany({ where: { orderId: o.id } })).toEqual([expect.objectContaining({ authorId: staff.id, body: 'Customer asked for gift wrap' })]);
  });

  it('search and filters; CSV export is formula-safe and audited', async () => {
    const { o } = await order('PAID');
    await db.order.update({ where: { id: o.id }, data: { shippingAddress: { ...address, fullName: '=HYPERLINK("http://evil")' } } });
    const q = parseOrderListQuery({ q: o.orderNumber, status: 'PAID', sort: 'nonsense', page: '-3' });
    expect(q).toMatchObject({ sort: 'placedAt', page: 1 });
    const { rows, total } = await listOrders(q);
    expect(total).toBe(1);
    expect(rows[0]!.orderNumber).toBe(o.orderNumber);
    expect((await listOrders(parseOrderListQuery({ q: o.orderNumber, status: 'SHIPPED' }))).total).toBe(0);

    const { csv, rows: count } = await exportOrdersCsv(parseOrderListQuery({ q: o.orderNumber }), as(staff));
    expect(count).toBe(1);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain(',9876543210,');
    expect(await db.auditLog.count({ where: { action: 'order.export', actorId: staff.id } })).toBeGreaterThan(0);
  });
});

describe('invoices', () => {
  function rzp(o: { grandTotal: number }, razorpayOrderId: string): RzpPayment {
    return { id: `pay_${randomUUID().slice(0, 14)}`, order_id: razorpayOrderId, amount: o.grandTotal, currency: 'INR', status: 'captured', method: 'upi' };
  }
  async function pay(o: { id: string; grandTotal: number }) {
    const ro = `order_${randomUUID().slice(0, 14)}`;
    const p = await db.payment.create({ data: { orderId: o.id, status: 'CREATED', amount: o.grandTotal, razorpayOrderId: ro } });
    return markOrderPaid(o.id, p.id, rzp(o, ro));
  }

  it('one invoice per order, unique numbers, seller frozen at issue time', async () => {
    const { o: a } = await order('PENDING', { qty: 1 });
    const { o: b } = await order('PENDING', { qty: 1 });
    await Promise.all([pay(a), pay(b)]);
    const [ia, ib] = await Promise.all([db.invoice.findUniqueOrThrow({ where: { orderId: a.id } }), db.invoice.findUniqueOrThrow({ where: { orderId: b.id } })]);
    expect(ia.invoiceNumber).not.toBe(ib.invoiceNumber);
    expect(ia.invoiceNumber).toMatch(/^[A-Z0-9]+\/\d{2}-\d{2}\/\d{6}$/);
    expect(ia.seller).toMatchObject({ name: expect.any(String) });
    // Paying again (webhook after verify) doesn't issue a second invoice.
    await pay(a);
    expect(await db.invoice.count({ where: { orderId: a.id } })).toBe(1);
  });

  it('downloads: owner and guest link yes; another customer, a wrong token or no invoice → 404', async () => {
    const { o: mine } = await order('PAID', { userId: alice.id });
    const { o: guest } = await order('PAID', { guestToken: true });
    const { o: unpaid } = await order('PENDING', { userId: alice.id });
    for (const o of [mine, guest]) await db.invoice.create({ data: { orderId: o.id, invoiceNumber: `T${RUN}${o.orderNumber.slice(-6)}`, financialYear: '2026-27' } });

    const get = (n: string, t?: string) => customerInvoice.GET(new NextRequest(`http://localhost/api/orders/${n}/invoice${t ? `?t=${t}` : ''}`), { params: Promise.resolve({ orderNumber: n }) });

    signIn(alice);
    const ok = await get(mine.orderNumber);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('application/pdf');
    expect(Buffer.from(await ok.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await get(unpaid.orderNumber)).status).toBe(404);

    signIn(bob);
    expect((await get(mine.orderNumber)).status).toBe(404);
    signIn(null);
    expect((await get(mine.orderNumber)).status).toBe(404);
    expect((await get(guest.orderNumber, guestOrderToken(guest.id))).status).toBe(200);
    expect((await get(guest.orderNumber, guestOrderToken(mine.id))).status).toBe(404);

    const adminGet = (n: string) => adminInvoice.GET(new Request(`http://localhost/api/admin/orders/${n}/invoice`), { params: Promise.resolve({ orderNumber: n }) });
    signIn(alice);
    expect((await adminGet(mine.orderNumber)).status).toBe(403);
    signIn(staff);
    expect((await adminGet(mine.orderNumber)).status).toBe(200);
  });
});
