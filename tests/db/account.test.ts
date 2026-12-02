import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import { db } from '../../src/lib/db';
import { setGateway, type PaymentGateway, type RzpPayment } from '../../src/server/payments/razorpay';
import { STRONG_PASSWORD, cleanup, createUser } from '../auth/helpers';

// The account area: a customer can only ever see or change their OWN orders and addresses (IDOR
// attempts below go through the real server actions), plus cancel rules, address rules, profile,
// account deletion and guest tracking.

let session: Session | null = null;
vi.mock('@/auth', () => ({ auth: async () => session, signOut: async () => {} }));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (fn: () => unknown) => fn }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': `acct-test-${Math.random()}` }) }));

const actions = await import('../../src/app/(shop)/account/actions');
const { getMyOrder, listMyOrders } = await import('../../src/server/account/orders');
const { cancelMyOrder } = await import('../../src/server/account/cancel');
const { saveMyAddress, deleteMyAddress, setMyDefaultAddress, listMyAddresses, MAX_ADDRESSES } = await import('../../src/server/account/addresses');
const { changeMyPassword, deleteMyAccount, updateMyProfile } = await import('../../src/server/account/profile');
const { trackOrder } = await import('../../src/server/account/track');
const { markOrderPaid } = await import('../../src/server/payments/mark-paid');

const RUN = randomUUID().slice(0, 8);
const tag = `acct-${RUN}`;
const PIN = '560001';
let categoryId = '';
let colorId = '';
let sku = 0;
let n = 0;
const createdPins: string[] = [];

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
  createRefund: async (paymentId, amount) => ({ id: `rfnd_${randomUUID().slice(0, 12)}`, payment_id: paymentId, amount, status: 'pending' }),
} satisfies PaymentGateway);

async function variant(stock = 10) {
  const p = await db.product.create({
    data: { name: `Acct Tee ${++sku}`, slug: `${tag}-${sku}`, categoryId, status: 'PUBLISHED', sizeGuideNote: 'x', variants: { create: { sku: `${tag}-${sku}`, size: 'M', colorId, price: 100_000, mrp: 150_000, stock } } },
    include: { variants: true },
  });
  return p.variants[0]!;
}

const address = { fullName: 'Asha Rao', phone: '9876543210', line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: PIN };

/** An order in a given state, with the stock books matching (reserved while PENDING, taken once PAID). */
async function order(userId: string | null, status: 'PENDING' | 'PAID' | 'PROCESSING' | 'SHIPPED', qty = 2, email = `o-${RUN}@example.com`) {
  const v = await variant(10);
  if (status === 'PENDING') await db.productVariant.update({ where: { id: v.id }, data: { reservedStock: qty } });
  else await db.productVariant.update({ where: { id: v.id }, data: { stock: 10 - qty } });
  const o = await db.order.create({
    data: {
      orderNumber: `WEB-2026-${String(900000 + ++n + Math.floor(Math.random() * 90000)).padStart(6, '0')}`,
      userId,
      email,
      phone: '9876543210',
      status,
      subtotal: 100_000 * qty,
      grandTotal: 100_000 * qty,
      expiresAt: new Date(Date.now() + 30 * 60_000),
      shippingAddress: address,
      billingAddress: address,
      items: { create: { variantId: v.id, productName: 'Acct Tee', sku: v.sku, size: 'M', colorName: 'Navy', unitPrice: 100_000, quantity: qty, lineTotal: 100_000 * qty, gstRate: 500, gstAmount: 9524, cgstAmount: 4762, sgstAmount: 4762 } },
      statusHistory: { create: { toStatus: status } },
    },
  });
  return { o, v };
}

function signIn(u: { id: string; role: Session['user']['role']; sessionVersion: number }) {
  session = { user: { id: u.id, role: u.role, email: 'x@example.com' }, sessionVersion: u.sessionVersion, expires: new Date(Date.now() + 60_000).toISOString() };
}
const fd = (obj: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(obj)) f.set(k, v);
  return f;
};
const stockOf = (id: string) => db.productVariant.findUniqueOrThrow({ where: { id }, select: { stock: true, reservedStock: true } });

let alice: Awaited<ReturnType<typeof createUser>>;
let bob: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `Acct ${RUN}`, slug: `${tag}-cat` } })).id;
  colorId = (await db.color.create({ data: { name: `AcctNavy${RUN}`, hex: '#1f2a44' } })).id;
  if (!(await db.serviceablePincode.findUnique({ where: { pincode: PIN } }))) {
    await db.serviceablePincode.create({ data: { pincode: PIN, city: `T${tag}`, state: 'Karnataka' } });
    createdPins.push(PIN);
  }
  alice = await createUser({ verified: true });
  bob = await createUser({ verified: true });
});

beforeEach(() => {
  session = null;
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
  await db.orderStatusHistory.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: ids } } });
  await db.order.deleteMany({ where: { id: { in: ids } } });
  await db.stockMovement.deleteMany({ where: { variantId: { in: vids } } });
  await db.product.deleteMany({ where: { id: { in: products.map((p) => p.id) } } });
  await db.category.deleteMany({ where: { id: categoryId } });
  await db.color.deleteMany({ where: { id: colorId } });
  await db.serviceablePincode.deleteMany({ where: { pincode: { in: createdPins } } });
  await db.rateLimit.deleteMany({ where: { key: { startsWith: 'track:' } } });
  await db.user.deleteMany({ where: { email: { startsWith: 'deleted-' }, deletedAt: { not: null }, orders: { none: {} } } });
  await cleanup();
});

describe('ownership (IDOR attempts)', () => {
  it('another customer’s order is never found, listed or cancellable', async () => {
    const { o, v } = await order(alice.id, 'PAID');
    expect(await getMyOrder(bob.id, o.orderNumber)).toBeNull();
    expect((await listMyOrders(bob.id)).rows.map((r) => r.orderNumber)).not.toContain(o.orderNumber);
    expect(await cancelMyOrder(bob.id, { orderNumber: o.orderNumber })).toMatchObject({ ok: false, status: 404 });

    // The same attempt through the real server action, logged in as Bob.
    signIn(bob);
    expect(await actions.cancelOrderAction({}, fd({ orderNumber: o.orderNumber }))).toMatchObject({ ok: false, message: 'Order not found.' });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PAID');
    expect(await stockOf(v.id)).toEqual({ stock: 8, reservedStock: 0 });
    expect(await getMyOrder(alice.id, o.orderNumber)).not.toBeNull(); // Alice still can
  });

  it('another customer’s address can’t be edited, deleted or made default', async () => {
    const a = await db.address.create({ data: { userId: alice.id, ...address, fullName: 'Alice Home', isDefault: true } });
    expect(await saveMyAddress(bob.id, a.id, { ...address, fullName: 'Hacked' })).toMatchObject({ ok: false, status: 404 });
    expect(await deleteMyAddress(bob.id, a.id)).toMatchObject({ ok: false, status: 404 });
    expect(await setMyDefaultAddress(bob.id, a.id)).toMatchObject({ ok: false, status: 404 });

    signIn(bob);
    expect(await actions.saveAddressAction({}, fd({ id: a.id, ...address, fullName: 'Hacked via action' }))).toMatchObject({ ok: false, message: 'Address not found.' });
    await actions.deleteAddressAction(fd({ id: a.id }));
    await actions.setDefaultAddressAction(fd({ id: a.id }));

    const after = await db.address.findUniqueOrThrow({ where: { id: a.id } });
    expect(after).toMatchObject({ fullName: 'Alice Home', userId: alice.id, isDefault: true });
    expect((await listMyAddresses(bob.id)).map((x) => x.id)).not.toContain(a.id);
    await db.address.delete({ where: { id: a.id } });
  });

  it('logged out: every action refuses', async () => {
    const { o } = await order(alice.id, 'PENDING');
    expect(await actions.cancelOrderAction({}, fd({ orderNumber: o.orderNumber }))).toMatchObject({ ok: false, message: expect.stringMatching(/log in/) });
    expect(await actions.saveAddressAction({}, fd(address))).toMatchObject({ ok: false });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PENDING');
  });
});

describe('cancelling', () => {
  it('PENDING: cancelled, reservation released, no refund request', async () => {
    const { o, v } = await order(alice.id, 'PENDING', 2);
    const r = await cancelMyOrder(alice.id, { orderNumber: o.orderNumber, reason: 'changed my mind' });
    expect(r).toMatchObject({ ok: true, refundRequested: false });
    const after = await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { refundRequests: true, statusHistory: true } });
    expect(after).toMatchObject({ status: 'CANCELLED', cancelReason: 'CUSTOMER' });
    expect(after.refundRequests).toHaveLength(0);
    expect(after.statusHistory.at(-1)?.note).toMatch(/changed my mind/);
    expect(await stockOf(v.id)).toEqual({ stock: 10, reservedStock: 0 });
    expect(await db.stockMovement.count({ where: { refId: o.id, reason: 'RELEASE' } })).toBe(1);
  });

  it('PAID (not yet packing): cancelled, stock put back, refund requested for admin approval', async () => {
    const { o, v } = await order(alice.id, 'PAID', 2);
    const r = await cancelMyOrder(alice.id, { orderNumber: o.orderNumber });
    expect(r).toMatchObject({ ok: true, refundRequested: true });
    const after = await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { refundRequests: true } });
    expect(after.status).toBe('CANCELLED');
    expect(after.refundRequests).toEqual([expect.objectContaining({ status: 'REQUESTED', amount: o.grandTotal, requestedById: alice.id })]);
    expect(await stockOf(v.id)).toEqual({ stock: 10, reservedStock: 0 });
    expect(await db.stockMovement.count({ where: { refId: o.id, reason: 'RESTOCK' } })).toBe(1);
  });

  it('PROCESSING and SHIPPED can’t be cancelled here', async () => {
    for (const status of ['PROCESSING', 'SHIPPED'] as const) {
      const { o } = await order(alice.id, status);
      expect(await cancelMyOrder(alice.id, { orderNumber: o.orderNumber })).toMatchObject({ ok: false, status: 409 });
      expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe(status);
    }
  });

  it('a double cancel (two tabs at once) restocks and requests a refund only once', async () => {
    const { o, v } = await order(alice.id, 'PAID', 1);
    const results = await Promise.all([cancelMyOrder(alice.id, { orderNumber: o.orderNumber }), cancelMyOrder(alice.id, { orderNumber: o.orderNumber })]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ message: 'This order is already cancelled.' });
    expect(await stockOf(v.id)).toEqual({ stock: 10, reservedStock: 0 });
    expect(await db.refundRequest.count({ where: { orderId: o.id } })).toBe(1);
  });

  it('a payment that lands after the customer cancelled is refunded, never revives the order', async () => {
    const { o, v } = await order(alice.id, 'PENDING', 1);
    const row = await db.payment.create({ data: { orderId: o.id, amount: o.grandTotal, razorpayOrderId: `order_${RUN}late` } });
    await cancelMyOrder(alice.id, { orderNumber: o.orderNumber });
    const p: RzpPayment = { id: `pay_${RUN}late`, order_id: `order_${RUN}late`, amount: o.grandTotal, currency: 'INR', status: 'captured' };
    expect(await markOrderPaid(o.id, row.id, p)).toMatchObject({ result: 'refunding' });
    const after = await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { refunds: true } });
    expect(after.status).toBe('CANCELLED');
    expect(after.refunds).toHaveLength(1);
    expect(await stockOf(v.id)).toEqual({ stock: 10, reservedStock: 0 });
  });
});

describe('addresses', () => {
  it('validates like checkout: fields, serviceable pincode, state matching the pincode', async () => {
    expect(await saveMyAddress(alice.id, null, { ...address, phone: '123', pincode: '12' })).toMatchObject({ ok: false, fields: { phone: expect.any(String), pincode: expect.any(String) } });
    expect(await saveMyAddress(alice.id, null, { ...address, pincode: '799999', state: 'Tripura' })).toMatchObject({ ok: false, status: 422, fields: { pincode: expect.any(String) } });
    expect(await saveMyAddress(alice.id, null, { ...address, state: 'Goa' })).toMatchObject({ ok: false, status: 422, fields: { state: expect.stringMatching(/Karnataka/) } });
    expect(await saveMyAddress(alice.id, null, { ...address, unexpected: 'x' } as never)).toMatchObject({ ok: false });
  });

  it('first address becomes the default; set-default moves it; deleting the default promotes another', async () => {
    const u = await createUser({ verified: true });
    await saveMyAddress(u.id, null, { ...address, fullName: 'First' });
    await saveMyAddress(u.id, null, { ...address, fullName: 'Second' });
    let list = await listMyAddresses(u.id);
    expect(list.find((a) => a.isDefault)?.fullName).toBe('First');
    const second = list.find((a) => a.fullName === 'Second')!;
    await setMyDefaultAddress(u.id, second.id);
    list = await listMyAddresses(u.id);
    expect(list.filter((a) => a.isDefault).map((a) => a.fullName)).toEqual(['Second']);
    await deleteMyAddress(u.id, second.id);
    list = await listMyAddresses(u.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ fullName: 'First', isDefault: true });
  });

  it('caps the address book', async () => {
    const u = await createUser({ verified: true });
    for (let i = 0; i < MAX_ADDRESSES; i++) await db.address.create({ data: { userId: u.id, ...address, fullName: `A${i}` } });
    expect(await saveMyAddress(u.id, null, address)).toMatchObject({ ok: false, status: 409 });
  });
});

describe('profile and account deletion', () => {
  it('updates name and phone, rejecting bad phones', async () => {
    expect(await updateMyProfile(alice.id, { name: 'Alice R', phone: '+91 98765 43210' })).toMatchObject({ ok: true });
    expect((await db.user.findUniqueOrThrow({ where: { id: alice.id } })).phone).toBe('9876543210');
    expect(await updateMyProfile(alice.id, { name: '', phone: '12' })).toMatchObject({ ok: false, fields: { name: expect.any(String), phone: expect.any(String) } });
    expect(await updateMyProfile(alice.id, { name: 'X', phone: '', role: 'ADMIN' })).toMatchObject({ ok: false }); // extra fields rejected
  });

  it('changing the password needs the current one and logs out every session', async () => {
    const u = await createUser({ verified: true });
    expect(await changeMyPassword(u.id, { currentPassword: 'wrong-password', newPassword: 'Another-Strong-Pass-77', confirmPassword: 'Another-Strong-Pass-77' })).toMatchObject({ ok: false, fields: { currentPassword: expect.any(String) } });
    expect(await changeMyPassword(u.id, { currentPassword: STRONG_PASSWORD, newPassword: 'Another-Strong-Pass-77', confirmPassword: 'Different-Strong-Pass-77' })).toMatchObject({ ok: false });
    expect(await changeMyPassword(u.id, { currentPassword: STRONG_PASSWORD, newPassword: 'Another-Strong-Pass-77', confirmPassword: 'Another-Strong-Pass-77' })).toMatchObject({ ok: true, loggedOut: true });
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).sessionVersion).toBe(u.sessionVersion + 1);
  });

  it('deleting the account needs the password and waits for active orders', async () => {
    const u = await createUser({ verified: true });
    expect(await deleteMyAccount(u.id, { password: 'nope' })).toMatchObject({ ok: false, fields: { password: expect.any(String) } });
    const { o } = await order(u.id, 'PAID');
    expect(await deleteMyAccount(u.id, { password: STRONG_PASSWORD })).toMatchObject({ ok: false, message: expect.stringMatching(/in progress/) });
    await db.order.update({ where: { id: o.id }, data: { status: 'DELIVERED' } });
  });

  it('deletes personal data but keeps orders', async () => {
    const u = await createUser({ verified: true });
    await db.address.create({ data: { userId: u.id, ...address } });
    const { o } = await order(u.id, 'PAID');
    await db.order.update({ where: { id: o.id }, data: { status: 'DELIVERED' } });
    const r = await deleteMyAccount(u.id, { password: STRONG_PASSWORD });
    expect(r).toMatchObject({ ok: true, loggedOut: true });
    const after = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after).toMatchObject({ name: null, phone: null, passwordHash: null, email: `deleted-${u.id}@deleted.invalid` });
    expect(after.deletedAt).not.toBeNull();
    expect(after.sessionVersion).toBe(u.sessionVersion + 1);
    expect(await db.address.count({ where: { userId: u.id } })).toBe(0);
    expect(await db.order.findUnique({ where: { id: o.id } })).not.toBeNull(); // kept
    // The old session no longer works.
    signIn(u);
    expect(await actions.updateProfileAction({}, fd({ name: 'Back', phone: '' }))).toMatchObject({ ok: false, message: expect.stringMatching(/log in/) });
  });
});

describe('guest tracking', () => {
  it('shows status only, for the right order number plus email or phone', async () => {
    const { o } = await order(null, 'PAID', 1, `guest-${RUN}@example.com`);
    const byEmail = await trackOrder({ orderNumber: o.orderNumber.toLowerCase(), contact: `GUEST-${RUN}@example.com` }, `ip-${RUN}-a`);
    expect(byEmail).toMatchObject({ ok: true, orderNumber: o.orderNumber, status: 'Paid' });
    expect(JSON.stringify(byEmail)).not.toMatch(/MG Road|9876543210|guest-|Acct Tee|100000/); // no address, phone, email, items or amounts
    expect(await trackOrder({ orderNumber: o.orderNumber, contact: '+91 98765 43210' }, `ip-${RUN}-b`)).toMatchObject({ ok: true });
  });

  it('wrong details and unknown orders look exactly the same', async () => {
    const { o } = await order(null, 'PAID', 1, `guest2-${RUN}@example.com`);
    const wrong = await trackOrder({ orderNumber: o.orderNumber, contact: 'someone-else@example.com' }, `ip-${RUN}-c`);
    const unknown = await trackOrder({ orderNumber: 'WEB-2026-999999', contact: 'someone-else@example.com' }, `ip-${RUN}-d`);
    expect(wrong).toEqual(unknown);
    expect(wrong.ok).toBe(false);
  });

  it('is rate limited per IP and per order number', async () => {
    const ip = `ip-${RUN}-limit`;
    let last;
    for (let i = 0; i < 11; i++) last = await trackOrder({ orderNumber: `WEB-2026-${String(800000 + i).padStart(6, '0')}`, contact: 'x@example.com' }, ip);
    expect(last).toMatchObject({ ok: false, message: expect.stringMatching(/Too many/) });

    const { o } = await order(null, 'PAID', 1, `guest3-${RUN}@example.com`);
    for (let i = 0; i < 5; i++) await trackOrder({ orderNumber: o.orderNumber, contact: 'guess@example.com' }, `ip-${RUN}-g${i}`);
    expect(await trackOrder({ orderNumber: o.orderNumber, contact: `guest3-${RUN}@example.com` }, `ip-${RUN}-fresh`)).toMatchObject({ ok: false, message: expect.stringMatching(/Too many/) });
  });
});
