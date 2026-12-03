import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/lib/db';
import type { EmailMessage } from '../../src/server/email';
import { setGateway, type PaymentGateway, type RzpPayment } from '../../src/server/payments/razorpay';
import { cleanup, createUser } from '../auth/helpers';

// The email outbox: real order data in templates, no duplicates, retries with backoff, permanent
// failures, and payment/checkout still succeeding while the provider is down.

vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (fn: () => unknown) => fn }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': `email-test-${Math.random()}` }) }));

const { setEmailService, EmailSendError } = await import('../../src/server/email');
const outbox = await import('../../src/server/email/outbox');
const emails = await import('../../src/server/payments/emails');
const { markOrderPaid } = await import('../../src/server/payments/mark-paid');
const { requestPasswordReset } = await import('../../src/server/auth/service');

const RUN = randomUUID().slice(0, 8);
const tag = `email-${RUN}`;
let categoryId = '';
let colorId = '';
let n = 0;

// A controllable provider: records what it sent, or fails the way a test asks.
let sent: EmailMessage[] = [];
let failWith: InstanceType<typeof EmailSendError> | Error | null = null;
function useFakeProvider() {
  setEmailService({
    async send(m) {
      if (failWith) throw failWith;
      sent.push(m);
      return { id: `fake_${sent.length}` };
    },
  });
}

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
  createRefund: async (paymentId, amount) => ({ id: `rfnd_${randomUUID().slice(0, 12)}`, payment_id: paymentId, amount, status: 'processed' }),
} satisfies PaymentGateway);

async function pendingOrder() {
  const p = await db.product.create({
    data: { name: `Email Tee ${++n}`, slug: `${tag}-${n}`, categoryId, status: 'PUBLISHED', sizeGuideNote: 'x', hsnCode: '6109', variants: { create: { sku: `${tag}-${n}`.toUpperCase(), size: 'L', colorId, price: 129_900, mrp: 149_900, stock: 10, reservedStock: 2 } } },
    include: { variants: true },
  });
  const v = p.variants[0]!;
  const address = { fullName: 'Kavya Iyer', phone: '9876543210', line1: '7 Lake Road', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' };
  return db.order.create({
    data: {
      orderNumber: `WEB-2026-${String(600000 + ++n + Math.floor(Math.random() * 90000)).padStart(6, '0')}`,
      email: `${tag}-buyer@example.com`,
      phone: '9876543210',
      status: 'PENDING',
      subtotal: 259_800,
      grandTotal: 259_800,
      taxTotal: 12_372,
      igstTotal: 12_372,
      taxableTotal: 247_428,
      placeOfSupply: 'Tamil Nadu',
      expiresAt: new Date(Date.now() + 30 * 60_000),
      shippingAddress: address,
      billingAddress: address,
      items: { create: { variantId: v.id, productName: p.name, sku: v.sku, size: 'L', colorName: 'Olive', hsnCode: '6109', unitPrice: 129_900, quantity: 2, lineTotal: 259_800, gstRate: 500, gstAmount: 12_372, taxableValue: 247_428, igstAmount: 12_372 } },
      statusHistory: { create: { toStatus: 'PENDING' } },
    },
  });
}

async function pay(o: { id: string; grandTotal: number }) {
  const ro = `order_${randomUUID().slice(0, 14)}`;
  const row = await db.payment.create({ data: { orderId: o.id, status: 'CREATED', amount: o.grandTotal, razorpayOrderId: ro } });
  const p: RzpPayment = { id: `pay_${randomUUID().slice(0, 14)}`, order_id: ro, amount: o.grandTotal, currency: 'INR', status: 'captured', method: 'upi' };
  return markOrderPaid(o.id, row.id, p);
}

const mine = () => ({ OR: [{ recipient: { contains: tag } }, { eventKey: { contains: tag } }] });

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `Email ${RUN}`, slug: `${tag}-cat` } })).id;
  colorId = (await db.color.create({ data: { name: `EmailOlive${RUN}`, hex: '#556b2f' } })).id;
  // Alerts go to a fixed test address, not to whichever admins exist in the shared test database.
  await db.setting.upsert({ where: { key: 'email.alertRecipients' }, create: { key: 'email.alertRecipients', value: [`${tag}-admin@example.com`] }, update: { value: [`${tag}-admin@example.com`] } });
});

beforeEach(() => {
  sent = [];
  failWith = null;
  useFakeProvider();
});

afterAll(async () => {
  setGateway(null);
  setEmailService(null);
  await db.setting.deleteMany({ where: { key: 'email.alertRecipients' } });
  const products = await db.product.findMany({ where: { slug: { startsWith: tag } }, select: { id: true, variants: { select: { id: true } } } });
  const vids = products.flatMap((p) => p.variants.map((v) => v.id));
  const orders = await db.order.findMany({ where: { items: { some: { variantId: { in: vids } } } }, select: { id: true, orderNumber: true } });
  const ids = orders.map((o) => o.id);
  await db.emailLog.deleteMany({ where: { OR: [mine(), ...orders.map((o) => ({ eventKey: { contains: o.orderNumber } }))] } });
  await db.invoice.deleteMany({ where: { orderId: { in: ids } } });
  await db.paymentIssue.deleteMany({ where: { orderId: { in: ids } } });
  await db.refund.deleteMany({ where: { orderId: { in: ids } } });
  await db.payment.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderStatusHistory.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: ids } } });
  await db.order.deleteMany({ where: { id: { in: ids } } });
  await db.stockMovement.deleteMany({ where: { variantId: { in: vids } } });
  await db.product.deleteMany({ where: { id: { in: products.map((p) => p.id) } } });
  await db.category.deleteMany({ where: { id: categoryId } });
  await db.color.deleteMany({ where: { id: colorId } });
  await cleanup();
});

describe('templates with real order data', () => {
  it('the confirmation is built from the order’s own snapshots', async () => {
    const o = await pendingOrder();
    expect((await pay(o)).result).toBe('paid');
    const msg = sent.find((m) => m.to === `${tag}-buyer@example.com`)!;
    expect(msg.subject).toBe(`Order ${o.orderNumber} confirmed`);
    for (const s of [o.orderNumber, `Email Tee`, 'Olive · L', 'Qty 2', '₹2,598', 'IGST', 'Kavya Iyer', 'Chennai, Tamil Nadu 600001', 'MC/']) {
      expect(msg.html).toContain(s);
      expect(msg.text).toContain(s);
    }
    // Guest order: the link carries the guest token.
    expect(msg.text).toMatch(new RegExp(`/order/${o.orderNumber}\\?t=`));
    // Admins got the new-order alert.
    expect(sent.some((m) => m.to === `${tag}-admin@example.com` && m.subject.startsWith(`New order ${o.orderNumber}`))).toBe(true);
    // Sent: the stored data is cleared, the provider id kept.
    const row = await db.emailLog.findFirstOrThrow({ where: { eventKey: `order.confirmed:${o.orderNumber}` } });
    expect(row).toMatchObject({ status: 'SENT', props: null, propsEncrypted: null, providerId: expect.stringMatching(/^fake_/), attempts: 1 });
  });
});

describe('no duplicates', () => {
  it('the same event queues and sends once, even if it happens again (webhook after verify)', async () => {
    const o = await pendingOrder();
    await pay(o);
    await pay(o); // a second confirmation of the same payment
    await outbox.queueEmail(db, { event: `order.confirmed:${o.orderNumber}`, template: 'orderDelivered', to: `${tag}-buyer@example.com`, props: { orderNumber: o.orderNumber, link: 'x' } });
    await outbox.sendDueEmails({ limit: 50 });
    expect(await db.emailLog.count({ where: { eventKey: `order.confirmed:${o.orderNumber}` } })).toBe(1);
    expect(sent.filter((m) => m.subject === `Order ${o.orderNumber} confirmed`)).toHaveLength(1);
  });

  it('the recipient is compared case-insensitively', async () => {
    const event = `test.case:${tag}`;
    expect(await outbox.queueEmail(db, { event, template: 'orderDelivered', to: `${tag}-X@Example.com`, props: { orderNumber: 'WEB-2026-000001', link: 'x' } })).toBe(true);
    expect(await outbox.queueEmail(db, { event, template: 'orderDelivered', to: `${tag}-x@example.com`, props: { orderNumber: 'WEB-2026-000001', link: 'x' } })).toBe(false);
  });

  it('two senders running at once never send the same email twice', async () => {
    const event = `test.race:${tag}`;
    await outbox.queueEmail(db, { event, template: 'orderDelivered', to: `${tag}-race@example.com`, props: { orderNumber: 'WEB-2026-000002', link: 'x' } });
    const row = await db.emailLog.findFirstOrThrow({ where: { eventKey: event } });
    await Promise.all([outbox.sendDueEmails({ ids: [row.id] }), outbox.sendDueEmails({ ids: [row.id] }), outbox.sendDueEmails({ ids: [row.id] })]);
    expect(sent.filter((m) => m.to === `${tag}-race@example.com`)).toHaveLength(1);
  });
});

describe('retries', () => {
  async function queueOne(label: string) {
    const event = `test.${label}:${tag}`;
    await outbox.queueEmail(db, { event, template: 'orderDelivered', to: `${tag}-${label}@example.com`, props: { orderNumber: 'WEB-2026-000003', link: 'x' } });
    return db.emailLog.findFirstOrThrow({ where: { eventKey: event } });
  }

  it('a temporary failure is retried with backoff, then sent', async () => {
    const row = await queueOne('retry');
    const t0 = new Date();
    failWith = new EmailSendError('Resend 500: down');
    expect(await outbox.sendDueEmails({ ids: [row.id], now: t0 })).toEqual({ sent: 0, retried: 1, failed: 0 });
    let r = await db.emailLog.findUniqueOrThrow({ where: { id: row.id } });
    expect(r).toMatchObject({ status: 'QUEUED', attempts: 1, lastError: 'Resend 500: down' });
    expect(r.nextAttemptAt.getTime() - t0.getTime()).toBe(60_000); // 1 minute after attempt 1

    failWith = null;
    expect(await outbox.sendDueEmails({ ids: [row.id], now: t0 })).toEqual({ sent: 0, retried: 0, failed: 0 }); // not due yet
    expect(await outbox.sendDueEmails({ ids: [row.id], now: new Date(t0.getTime() + 61_000) })).toMatchObject({ sent: 1 });
    r = await db.emailLog.findUniqueOrThrow({ where: { id: row.id } });
    expect(r).toMatchObject({ status: 'SENT', attempts: 2, lastError: null });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.idempotencyKey).toBe(row.id); // same key on every attempt: the provider sends once
  });

  it('backs off 1, 5, 15, 60, 180, 360 minutes, then gives up (FAILED); admins can retry it', async () => {
    const row = await queueOne('giveup');
    failWith = new Error('socket hang up');
    let now = new Date();
    const waits: number[] = [];
    for (let i = 0; i < outbox.MAX_ATTEMPTS; i++) {
      await outbox.sendDueEmails({ ids: [row.id], now });
      const r = await db.emailLog.findUniqueOrThrow({ where: { id: row.id } });
      if (r.status === 'FAILED') break;
      waits.push((r.nextAttemptAt.getTime() - now.getTime()) / 60_000);
      now = new Date(r.nextAttemptAt.getTime() + 1000);
    }
    expect(waits).toEqual([1, 5, 15, 60, 180, 360]);
    expect(await db.emailLog.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: 'FAILED', attempts: 7, lastError: 'socket hang up' });

    failWith = null;
    const admin = await createUser({ role: 'ADMIN' });
    expect(await outbox.retryEmail(admin, row.id)).toMatchObject({ ok: true });
    expect(await db.emailLog.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: 'SENT' });
    expect(await db.auditLog.count({ where: { entityId: row.id, action: 'email.retry' } })).toBe(1);
    await db.auditLog.deleteMany({ where: { entityId: row.id } });
  });

  it('a refused address fails at once, without retries', async () => {
    const row = await queueOne('bad');
    failWith = new EmailSendError('Resend 422 validation_error: Invalid `to` field', true);
    expect(await outbox.sendDueEmails({ ids: [row.id] })).toEqual({ sent: 0, retried: 0, failed: 1 });
    expect(await db.emailLog.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: 'FAILED', attempts: 1 });
  });

  it('an email claimed by a sender that crashed is picked up again after its lock expires', async () => {
    const row = await queueOne('crash');
    await db.emailLog.update({ where: { id: row.id }, data: { status: 'SENDING', attempts: 1, lockedUntil: new Date(Date.now() + 60_000) } });
    expect((await outbox.sendDueEmails({ ids: [row.id] })).sent).toBe(0);
    expect((await outbox.sendDueEmails({ ids: [row.id], now: new Date(Date.now() + 3 * 60_000) })).sent).toBe(1);
  });
});

describe('provider down', () => {
  it('payment still succeeds; the emails wait in the outbox and go out later', async () => {
    failWith = new EmailSendError('Resend 503: service unavailable');
    const o = await pendingOrder();
    expect((await pay(o)).result).toBe('paid');
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PAID');
    expect(await db.invoice.count({ where: { orderId: o.id } })).toBe(1);
    const row = await db.emailLog.findFirstOrThrow({ where: { eventKey: `order.confirmed:${o.orderNumber}` } });
    expect(row).toMatchObject({ status: 'QUEUED', lastError: 'Resend 503: service unavailable' });
    expect(row.props).not.toBeNull(); // kept for the retry

    failWith = null;
    await outbox.sendDueEmails({ ids: [row.id], now: new Date(Date.now() + 2 * 60_000) });
    expect(sent.map((m) => m.subject)).toContain(`Order ${o.orderNumber} confirmed`);
  });

  it('a provider that throws something unexpected doesn’t break account flows either', async () => {
    failWith = new Error('boom');
    const u = await createUser({ verified: true });
    expect(await requestPasswordReset({ email: u.email }, `ip-${RUN}`)).toMatchObject({ ok: true });
    const row = await db.emailLog.findFirstOrThrow({ where: { recipient: u.email, template: 'resetPassword' } });
    // The reset link is stored encrypted, never in plain text.
    expect(row.props).toBeNull();
    expect(row.propsEncrypted).toMatch(/^v1\./);
    expect(row.propsEncrypted).not.toContain('token');

    failWith = null;
    await outbox.sendDueEmails({ ids: [row.id], now: new Date(Date.now() + 2 * 60_000) });
    expect(await db.emailLog.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: 'SENT', propsEncrypted: null });
    expect(sent.find((m) => m.to === u.email)!.text).toMatch(/reset-password\?token=[A-Za-z0-9_-]{20,}/);
    await db.emailLog.deleteMany({ where: { recipient: u.email } });
  });
});

describe('other events', () => {
  it('shipped, delivered and payment-failed emails use the order’s data and are queued once', async () => {
    const o = await pendingOrder();
    await pay(o);
    await db.order.update({ where: { id: o.id }, data: { status: 'SHIPPED', courierName: 'Blue Dart', trackingNumber: 'BD12345678' } });
    await emails.queueOrderShipped(db, o.id);
    await emails.queueOrderShipped(db, o.id);
    await emails.queueOrderDelivered(db, o.id);
    await outbox.sendDueEmails({ limit: 50 });
    const shipped = sent.filter((m) => m.subject === `Order ${o.orderNumber} has shipped`);
    expect(shipped).toHaveLength(1);
    expect(shipped[0]!.text).toContain('BD12345678');
    expect(shipped[0]!.text).toContain('bluedart.com');
    expect(sent.some((m) => m.subject === `Order ${o.orderNumber} was delivered`)).toBe(true);

    const o2 = await pendingOrder();
    const p = await db.payment.create({ data: { orderId: o2.id, status: 'FAILED', amount: o2.grandTotal, razorpayOrderId: `order_${randomUUID().slice(0, 14)}`, errorDescription: 'Card declined', failedAt: new Date() } });
    await emails.queuePaymentFailed(db, p.id);
    await outbox.sendDueEmails({ limit: 50 });
    const failed = sent.find((m) => m.subject.startsWith('Payment didn’t go through') && m.subject.includes(o2.orderNumber))!;
    expect(failed.text).toContain('Card declined');
    expect(failed.text).toMatch(new RegExp(`/order/${o2.orderNumber}\\?t=`));
  });

  it('back in stock: emailed once when the variant can be bought again', async () => {
    const o = await pendingOrder();
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.id } });
    await db.productVariant.update({ where: { id: item.variantId }, data: { stock: 0, reservedStock: 0 } });
    const req = await db.backInStockRequest.create({ data: { variantId: item.variantId, email: `${tag}-wait@example.com` } });
    await emails.queueBackInStock();
    expect((await db.backInStockRequest.findUniqueOrThrow({ where: { id: req.id } })).notifiedAt).toBeNull(); // still sold out

    await db.productVariant.update({ where: { id: item.variantId }, data: { stock: 3 } });
    await emails.queueBackInStock();
    await emails.queueBackInStock();
    await outbox.sendDueEmails({ limit: 50 });
    expect(sent.filter((m) => m.to === `${tag}-wait@example.com`)).toHaveLength(1);
    expect((await db.backInStockRequest.findUniqueOrThrow({ where: { id: req.id } })).notifiedAt).not.toBeNull();
    await db.backInStockRequest.delete({ where: { id: req.id } });
  });
});
