// Admin › Returns: approve or reject, receive and inspect (restock or write-off), refund (ADMIN only,
// limited to the returned items' value) and the exchange order. Every step locks the return row,
// refuses a step that doesn't follow from the current status, writes AuditLog (and StockMovement when
// stock changes) in the same transaction, and queues the customer's email.

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma, ReturnStatus } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { paiseToRupeesInput } from '@/lib/money';
import { can } from '@/lib/permissions';
import { COURIER_PATTERN, TRACKING_PATTERN, type OrderStatus } from '@/lib/orders/status';
import { logAudit } from '@/server/audit';
import type { CurrentUser } from '@/server/auth/session';
import { revalidateCatalog } from '@/server/catalog/revalidate';
import { kickEmails } from '@/server/email/outbox';
import { nextOrderNumber } from '@/server/orders/number';
import { changeOrderStatus } from '@/server/orders/transitions';
import { issueRefund, refundableFor } from '@/server/payments/admin-refund';
import { getSettings } from '@/server/settings';
import { queueReturnEmail } from './returns';

type Tx = Prisma.TransactionClient;
type Actor = Pick<CurrentUser, 'id' | 'role'>;
export type AdminReturnResult = { ok: true; message: string } | { ok: false; status: number; message: string; field?: string };

const OPEN: ReturnStatus[] = ['REQUESTED', 'APPROVED'];
const id = z.string().trim().min(1).max(40);

class Stop extends Error {
  constructor(public result: AdminReturnResult) {
    super(result.message);
  }
}
const stop = (status: number, message: string, field?: string): never => {
  throw new Stop({ ok: false, status, message, field });
};

async function run(fn: (tx: Tx) => Promise<AdminReturnResult>): Promise<AdminReturnResult> {
  try {
    const r = await db.$transaction(fn, { timeout: 20_000 });
    await kickEmails();
    return r;
  } catch (e) {
    if (e instanceof Stop) return e.result;
    throw e;
  }
}

async function lockReturn(tx: Tx, returnId: string) {
  await tx.$queryRaw`SELECT "id" FROM "ReturnRequest" WHERE "id" = ${returnId} FOR UPDATE`;
  const r = await tx.returnRequest.findUnique({
    where: { id: returnId },
    include: {
      order: { select: { id: true, orderNumber: true, status: true, shippingAddress: true, email: true, phone: true, userId: true, shippingTotal: true, kind: true } },
      items: { include: { orderItem: true, exchangeVariant: { select: { id: true, size: true, sku: true, mrp: true, colorId: true, color: { select: { name: true } }, product: { select: { name: true, hsnCode: true, images: { take: 1, orderBy: { position: 'asc' }, select: { url: true } } } } } } } },
    },
  });
  if (!r) stop(404, 'Return not found.');
  return r!;
}

/**
 * Keeps the order's status in step with its returns: while any request is open it stays
 * RETURN_REQUESTED; once none are open it becomes RETURNED (if any were accepted) or goes back to
 * DELIVERED (all rejected).
 */
async function settleOrderStatus(tx: Tx, orderId: string, actorId: string, note: string) {
  const rows = await tx.$queryRaw<{ status: OrderStatus }[]>`SELECT "status" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
  const status = rows[0]?.status;
  if (status !== 'RETURN_REQUESTED') return;
  const returns = await tx.returnRequest.findMany({ where: { orderId }, select: { status: true } });
  if (returns.some((r) => OPEN.includes(r.status))) return;
  const accepted = returns.some((r) => r.status !== 'REJECTED');
  await changeOrderStatus(tx, { id: orderId, status }, accepted ? 'RETURNED' : 'DELIVERED', { changedById: actorId, note });
}

// ───────── Approve / reject / switch ─────────

export const approveSchema = z.strictObject({
  id,
  method: z.enum(['PICKUP', 'CUSTOMER_SHIPS'], { error: 'Choose how the item comes back.' }),
  courierName: z.string().trim().max(60).optional().transform((v) => v || null),
  trackingNumber: z.string().trim().max(40).optional().transform((v) => (v ? v.toUpperCase() : null)),
});

/** Accepts the request. For an exchange the new sizes are reserved now, so nobody else can buy them. */
export async function approveReturn(actor: Actor, raw: unknown): Promise<AdminReturnResult> {
  const p = approveSchema.safeParse(raw);
  if (!p.success) return { ok: false, status: 400, message: p.error.issues[0]?.message ?? 'Invalid request.', field: p.error.issues[0]?.path[0]?.toString() };
  const input = p.data;
  if (input.courierName && !COURIER_PATTERN.test(input.courierName)) return { ok: false, status: 400, field: 'courierName', message: 'Enter the courier’s name.' };
  if (input.trackingNumber && !TRACKING_PATTERN.test(input.trackingNumber)) return { ok: false, status: 400, field: 'trackingNumber', message: 'Tracking numbers are 4–40 letters, digits or dashes.' };
  const settings = await getSettings();
  return run(async (tx) => {
    const r = await lockReturn(tx, input.id);
    if (r.status !== 'REQUESTED') stop(409, `This request is already ${r.status.toLowerCase()}.`);
    if (r.type === 'EXCHANGE') {
      const ids = [...new Set(r.items.map((i) => i.exchangeVariantId!))].sort();
      await tx.$queryRaw`SELECT "id" FROM "ProductVariant" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
      const vs = new Map((await tx.productVariant.findMany({ where: { id: { in: ids } }, select: { id: true, size: true, stock: true, reservedStock: true, isActive: true } })).map((v) => [v.id, v]));
      const need = new Map<string, number>();
      for (const i of r.items) need.set(i.exchangeVariantId!, (need.get(i.exchangeVariantId!) ?? 0) + i.quantity);
      for (const [vid, qty] of need) {
        const v = vs.get(vid);
        if (!v || !v.isActive || v.stock - v.reservedStock < qty) {
          stop(409, `${v ? `Size ${v.size}` : 'The new size'} has sold out since the request. Switch this request to a refund, or reject it with a note.`);
        }
      }
      for (const [vid, qty] of need) {
        await tx.$executeRaw`UPDATE "ProductVariant" SET "reservedStock" = "reservedStock" + ${qty}, "updatedAt" = now() WHERE "id" = ${vid}`;
        await tx.stockMovement.create({ data: { variantId: vid, change: qty, reason: 'RESERVE', refType: 'Return', refId: r.id, createdById: actor.id, note: `Held for exchange ${r.number}` } });
      }
    }
    await tx.returnRequest.update({
      where: { id: r.id },
      data: { status: 'APPROVED', method: input.method, courierName: input.courierName, trackingNumber: input.trackingNumber, decidedById: actor.id, decidedAt: new Date() },
    });
    await logAudit({ actor, action: 'return.approve', entity: 'ReturnRequest', entityId: r.id, before: { status: r.status }, after: { status: 'APPROVED', method: input.method, courierName: input.courierName, trackingNumber: input.trackingNumber }, tx });
    const address = settings['business.address'] ? settings['business.address'].replace(/\s*\n\s*/g, ', ') : null;
    await queueReturnEmail(tx, r.id, 'returnApproved', { address });
    return { ok: true, message: r.type === 'EXCHANGE' ? `${r.number} approved; the new size is reserved.` : `${r.number} approved.` };
  });
}

/** Gives back sizes reserved for an approved exchange (RELEASE movements). */
async function releaseExchangeHold(tx: Tx, r: Awaited<ReturnType<typeof lockReturn>>, actorId: string, why: string) {
  if (r.type !== 'EXCHANGE' || r.status !== 'APPROVED') return;
  const need = new Map<string, number>();
  for (const i of r.items) need.set(i.exchangeVariantId!, (need.get(i.exchangeVariantId!) ?? 0) + i.quantity);
  const ids = [...need.keys()].sort();
  await tx.$queryRaw`SELECT "id" FROM "ProductVariant" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
  for (const [vid, qty] of need) {
    await tx.$executeRaw`UPDATE "ProductVariant" SET "reservedStock" = "reservedStock" - ${qty}, "updatedAt" = now() WHERE "id" = ${vid}`;
    await tx.stockMovement.create({ data: { variantId: vid, change: -qty, reason: 'RELEASE', refType: 'Return', refId: r.id, createdById: actorId, note: why } });
  }
}

export const rejectSchema = z.strictObject({ id, reason: z.string().trim().min(5, { error: 'Tell the customer why (at least a few words).' }).max(500) });

/** Refuses a request (before the item is received). An approved exchange gives its reserved size back. */
export async function rejectReturn(actor: Actor, raw: unknown): Promise<AdminReturnResult> {
  const p = rejectSchema.safeParse(raw);
  if (!p.success) return { ok: false, status: 400, field: 'reason', message: p.error.issues[0]?.message ?? 'Invalid request.' };
  return run(async (tx) => {
    const r = await lockReturn(tx, p.data.id);
    if (!OPEN.includes(r.status)) stop(409, `This request is already ${r.status.toLowerCase()}.`);
    await releaseExchangeHold(tx, r, actor.id, `Exchange ${r.number} rejected`);
    await tx.returnRequest.update({ where: { id: r.id }, data: { status: 'REJECTED', rejectReason: p.data.reason, decidedById: actor.id, decidedAt: new Date() } });
    await logAudit({ actor, action: 'return.reject', entity: 'ReturnRequest', entityId: r.id, before: { status: r.status }, after: { status: 'REJECTED', reason: p.data.reason }, tx });
    await queueReturnEmail(tx, r.id, 'returnRejected', { reason: p.data.reason });
    await settleOrderStatus(tx, r.orderId, actor.id, `${r.number} rejected.`);
    return { ok: true, message: `${r.number} rejected.` };
  });
}

/** An exchange whose new size isn't available can become a refund instead (the customer is told by email). */
export async function switchToRefund(actor: Actor, raw: unknown): Promise<AdminReturnResult> {
  const p = z.strictObject({ id }).safeParse(raw);
  if (!p.success) return { ok: false, status: 400, message: 'Invalid request.' };
  return run(async (tx) => {
    const r = await lockReturn(tx, p.data.id);
    if (r.type !== 'EXCHANGE' || !OPEN.includes(r.status)) stop(409, 'Only an open exchange can be switched to a refund.');
    await releaseExchangeHold(tx, r, actor.id, `Exchange ${r.number} switched to a refund`);
    await tx.returnItem.updateMany({ where: { returnRequestId: r.id }, data: { exchangeVariantId: null } });
    await tx.returnRequest.update({ where: { id: r.id }, data: { type: 'REFUND' } });
    await logAudit({ actor, action: 'return.switchToRefund', entity: 'ReturnRequest', entityId: r.id, before: { type: 'EXCHANGE', status: r.status }, after: { type: 'REFUND' }, tx });
    return { ok: true, message: `${r.number} is now a refund.` };
  });
}

// ───────── Receive and inspect ─────────

export const receiveSchema = z.strictObject({
  id,
  items: z
    .array(z.strictObject({ id, outcome: z.enum(['RESTOCK', 'WRITE_OFF'], { error: 'Choose restock or write-off for each item.' }), note: z.string().trim().max(300).optional().transform((v) => v || null) }))
    .min(1)
    .max(50),
});

/**
 * The parcel is back and checked. Every unit comes back into stock (RETURN movement); written-off units
 * then leave again as DAMAGED, so the history shows both. An exchange then gets its replacement order.
 */
export async function receiveReturn(actor: Actor, raw: unknown): Promise<AdminReturnResult> {
  const p = receiveSchema.safeParse(raw);
  if (!p.success) return { ok: false, status: 400, message: p.error.issues[0]?.message ?? 'Invalid request.' };
  return run(async (tx) => {
    const r = await lockReturn(tx, p.data.id);
    if (r.status !== 'APPROVED') stop(409, r.status === 'REQUESTED' ? 'Approve the request first.' : `This request is already ${r.status.toLowerCase()}.`);
    const outcomes = new Map(p.data.items.map((i) => [i.id, i]));
    if (r.items.some((i) => !outcomes.has(i.id)) || outcomes.size !== r.items.length) stop(400, 'Choose restock or write-off for every item.');

    const ids = [...new Set(r.items.map((i) => i.orderItem.variantId))].sort();
    await tx.$queryRaw`SELECT "id" FROM "ProductVariant" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
    let restocked = 0;
    for (const i of r.items) {
      const o = outcomes.get(i.id)!;
      const vid = i.orderItem.variantId;
      await tx.$executeRaw`UPDATE "ProductVariant" SET "stock" = "stock" + ${i.quantity}, "updatedAt" = now() WHERE "id" = ${vid}`;
      await tx.stockMovement.create({ data: { variantId: vid, change: i.quantity, reason: 'RETURN', refType: 'Return', refId: r.id, createdById: actor.id, note: `Returned in ${r.number}` } });
      if (o.outcome === 'WRITE_OFF') {
        await tx.$executeRaw`UPDATE "ProductVariant" SET "stock" = "stock" - ${i.quantity}, "updatedAt" = now() WHERE "id" = ${vid}`;
        await tx.stockMovement.create({ data: { variantId: vid, change: -i.quantity, reason: 'DAMAGED', refType: 'Return', refId: r.id, createdById: actor.id, note: o.note ?? `Written off after inspection (${r.number})` } });
      } else restocked += i.quantity;
      await tx.returnItem.update({ where: { id: i.id }, data: { outcome: o.outcome, inspectionNote: o.note } });
    }

    let exchangeOrderNumber: string | null = null;
    if (r.type === 'EXCHANGE') exchangeOrderNumber = await createExchangeOrder(tx, r, actor.id);
    const status: ReturnStatus = r.type === 'EXCHANGE' ? 'EXCHANGED' : 'RECEIVED';
    await tx.returnRequest.update({ where: { id: r.id }, data: { status, receivedAt: new Date() } });
    await logAudit({
      actor,
      action: 'return.receive',
      entity: 'ReturnRequest',
      entityId: r.id,
      before: { status: r.status },
      after: { status, outcomes: p.data.items.map((i) => ({ id: i.id, outcome: i.outcome })), exchangeOrderNumber },
      tx,
    });
    await queueReturnEmail(tx, r.id, 'returnReceived');
    await settleOrderStatus(tx, r.orderId, actor.id, `${r.number} received.`);
    return {
      ok: true,
      message: exchangeOrderNumber
        ? `${r.number} received. Replacement order ${exchangeOrderNumber} is ready to pack.`
        : `${r.number} received${restocked ? ` (${restocked} back in stock)` : ''}. ${can(actor, 'refunds.issue') ? 'You can refund it now.' : 'An admin can refund it now.'}`,
    };
  }).then((res) => {
    if (res.ok) revalidateCatalog();
    return res;
  });
}

/**
 * The replacement for an exchange: a zero-value order (kind EXCHANGE) linked to the return, ready to
 * pack (PROCESSING; no payment, not a sale). The size reserved at approval becomes a stock deduction.
 */
async function createExchangeOrder(tx: Tx, r: Awaited<ReturnType<typeof lockReturn>>, actorId: string): Promise<string> {
  const ids = [...new Set(r.items.map((i) => i.exchangeVariantId!))].sort();
  await tx.$queryRaw`SELECT "id" FROM "ProductVariant" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
  const now = new Date();
  const orderNumber = await nextOrderNumber(tx, now);
  const order = await tx.order.create({
    data: {
      orderNumber,
      kind: 'EXCHANGE',
      returnRequestId: r.id,
      userId: r.order.userId,
      email: r.order.email,
      phone: r.order.phone,
      status: 'PROCESSING',
      placedAt: now,
      subtotal: 0,
      grandTotal: 0,
      shippingAddress: r.order.shippingAddress as Prisma.InputJsonValue,
      billingAddress: r.order.shippingAddress as Prisma.InputJsonValue,
      notes: `Exchange for ${r.number} (order ${r.order.orderNumber})`,
      items: {
        create: r.items.map((i) => {
          const v = i.exchangeVariant!;
          return {
            variantId: v.id,
            productName: v.product.name,
            sku: v.sku,
            size: v.size,
            colorName: v.color.name,
            imageUrl: v.product.images[0]?.url ?? null,
            hsnCode: v.product.hsnCode,
            mrp: v.mrp,
            unitPrice: 0,
            quantity: i.quantity,
            lineTotal: 0,
            gstRate: 0,
            gstAmount: 0,
          };
        }),
      },
      statusHistory: { create: { fromStatus: null, toStatus: 'PROCESSING', changedById: actorId, note: `Replacement for exchange ${r.number} (order ${r.order.orderNumber}).` } },
    },
  });
  for (const i of r.items) {
    const vid = i.exchangeVariantId!;
    await tx.$executeRaw`UPDATE "ProductVariant" SET "stock" = "stock" - ${i.quantity}, "reservedStock" = "reservedStock" - ${i.quantity}, "updatedAt" = now() WHERE "id" = ${vid}`;
    await tx.stockMovement.create({ data: { variantId: vid, change: -i.quantity, reason: 'SALE', refType: 'Order', refId: order.id, createdById: actorId, note: `Exchange ${r.number}` } });
  }
  return orderNumber;
}

// ───────── Refund (ADMIN) ─────────

/** What a received return refunds: its items' paid value, plus shipping only when configured and everything came back. */
export async function returnRefundAmount(client: Tx | typeof db, returnId: string) {
  const r = await client.returnRequest.findUniqueOrThrow({ where: { id: returnId }, include: { items: true, order: { select: { id: true, shippingTotal: true, items: { select: { id: true, quantity: true } } } } } });
  const settings = await getSettings();
  const items = r.items.reduce((s, i) => s + i.value, 0);
  let shipping = 0;
  if (settings['returns.refundShipping'] && r.order.shippingTotal > 0) {
    const accepted = await client.returnItem.groupBy({
      by: ['orderItemId'],
      where: { returnRequest: { orderId: r.order.id, status: { in: ['RECEIVED', 'REFUNDED', 'CLOSED', 'EXCHANGED'] }, type: 'REFUND' } },
      _sum: { quantity: true },
    });
    const back = new Map(accepted.map((a) => [a.orderItemId, a._sum.quantity ?? 0]));
    const allBack = r.order.items.every((i) => (back.get(i.id) ?? 0) >= i.quantity);
    const shippingAlready = await client.returnRequest.count({ where: { orderId: r.order.id, refundShipping: true, id: { not: r.id } } });
    if (allBack && shippingAlready === 0) shipping = r.order.shippingTotal;
  }
  return { items, shipping, total: items + shipping };
}

export async function refundReturn(actor: Actor, raw: unknown): Promise<AdminReturnResult> {
  if (!can(actor, 'refunds.issue')) return { ok: false, status: 403, message: 'Only admins can issue refunds.' };
  const p = z.strictObject({ id, idempotencyKey: z.uuid() }).safeParse(raw);
  if (!p.success) return { ok: false, status: 400, message: 'Invalid request.' };
  const r = await db.returnRequest.findUnique({ where: { id: p.data.id }, include: { order: { select: { orderNumber: true, id: true } } } });
  if (!r) return { ok: false, status: 404, message: 'Return not found.' };
  if (r.type !== 'REFUND' || r.status !== 'RECEIVED') return { ok: false, status: 409, message: r.status === 'REFUNDED' ? 'This return is already refunded.' : 'Refunds are for refund returns that have been received.' };
  const amount = await returnRefundAmount(db, r.id);
  const left = (await refundableFor(db, r.order.id)).total;
  if (amount.total <= 0) return { ok: false, status: 409, message: 'Nothing to refund for this return.' };
  if (amount.total > left) return { ok: false, status: 409, message: `Only ${paiseToRupeesInput(left)} is left to refund on this order (part was already refunded).` };
  if (amount.shipping) await db.returnRequest.update({ where: { id: r.id }, data: { refundShipping: true } });
  const res = await issueRefund(actor, {
    orderNumber: r.order.orderNumber,
    amount: paiseToRupeesInput(amount.total),
    reason: `Return ${r.number}`,
    idempotencyKey: p.data.idempotencyKey,
    returnRequestId: r.id,
  });
  if (!res.ok) {
    if (amount.shipping) await db.returnRequest.update({ where: { id: r.id }, data: { refundShipping: false } });
    return { ok: false, status: res.status, message: res.message };
  }
  await logAudit({ actor, action: 'return.refund', entity: 'ReturnRequest', entityId: r.id, after: { refundId: res.refundId, items: amount.items, shipping: amount.shipping } });
  return { ok: true, message: res.message };
}

/** Marks a finished return CLOSED (e.g. the replacement arrived). */
export async function closeReturn(actor: Actor, raw: unknown): Promise<AdminReturnResult> {
  const p = z.strictObject({ id }).safeParse(raw);
  if (!p.success) return { ok: false, status: 400, message: 'Invalid request.' };
  return run(async (tx) => {
    const r = await lockReturn(tx, p.data.id);
    if (!['REFUNDED', 'EXCHANGED', 'RECEIVED'].includes(r.status)) stop(409, 'Only received, refunded or exchanged returns can be closed.');
    if (r.status === 'RECEIVED' && r.type === 'REFUND') stop(409, 'Refund it first, or it can’t be closed.');
    await tx.returnRequest.update({ where: { id: r.id }, data: { status: 'CLOSED' } });
    await logAudit({ actor, action: 'return.close', entity: 'ReturnRequest', entityId: r.id, before: { status: r.status }, after: { status: 'CLOSED' }, tx });
    return { ok: true, message: `${r.number} closed.` };
  });
}

// ───────── Reading ─────────

export const RETURNS_PAGE_SIZE = 25;
export const RETURN_STATUSES: ReturnStatus[] = ['REQUESTED', 'APPROVED', 'REJECTED', 'RECEIVED', 'REFUNDED', 'EXCHANGED', 'CLOSED'];

export async function listReturns(q: { status?: ReturnStatus; search?: string; page: number }) {
  const where: Prisma.ReturnRequestWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.search ? { OR: [{ number: { contains: q.search, mode: 'insensitive' } }, { order: { orderNumber: { contains: q.search, mode: 'insensitive' } } }, { order: { email: { contains: q.search, mode: 'insensitive' } } }] } : {}),
  };
  const [rows, total, counts] = await Promise.all([
    db.returnRequest.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (q.page - 1) * RETURNS_PAGE_SIZE,
      take: RETURNS_PAGE_SIZE,
      include: { order: { select: { orderNumber: true, email: true, shippingAddress: true } }, items: { select: { quantity: true, value: true } } },
    }),
    db.returnRequest.count({ where }),
    db.returnRequest.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  return { rows, total, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Partial<Record<ReturnStatus, number>> };
}

export async function getReturn(returnId: string) {
  return db.returnRequest.findUnique({
    where: { id: returnId },
    include: {
      order: { select: { id: true, orderNumber: true, status: true, email: true, phone: true, shippingAddress: true, deliveredAt: true, shippingTotal: true } },
      items: { include: { orderItem: true, exchangeVariant: { select: { size: true, sku: true, color: { select: { name: true } } } } } },
      photos: true,
      decidedBy: { select: { name: true, email: true } },
      refund: { select: { id: true, status: true, amount: true, razorpayRefundId: true } },
      exchangeOrder: { select: { orderNumber: true, status: true } },
    },
  });
}

/** A fresh key for a refund form (one per page load; a double click sends the same key). */
export const newRefundKey = () => randomUUID();
