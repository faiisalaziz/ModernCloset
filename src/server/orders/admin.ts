// Admin order management: the list (filters, search, CSV export), one order's details, status changes,
// cancelling, tracking and internal notes. Callers check `orders.manage` first; status changes also
// check the permission of the specific change (src/lib/orders/status.ts › STAFF_TRANSITIONS).

import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { toCsv, type CsvCell } from '@/lib/csv';
import { db } from '@/lib/db';
import { findState } from '@/lib/india';
import { can } from '@/lib/permissions';
import { COURIER_PATTERN, ORDER_STATUSES, TRACKING_PATTERN, staffTransition, type OrderStatus } from '@/lib/orders/status';
import { logAudit } from '@/server/audit';
import type { CurrentUser } from '@/server/auth/session';
import { kickEmails } from '@/server/email/outbox';
import { queueOrderCancelled, queueOrderDelivered, queueOrderShipped } from '@/server/payments/emails';
import { refundableFor } from '@/server/payments/admin-refund';
import { ORDER_NUMBER_PATTERN } from './number';
import { releasePendingOrder } from './release';
import { changeOrderStatus } from './transitions';

type Tx = Prisma.TransactionClient;
type Actor = Pick<CurrentUser, 'id' | 'role'>;

export const ORDERS_PAGE_SIZE = 25;
export const EXPORT_MAX_ROWS = 10_000;
const ORDER_SORTS = ['placedAt', 'grandTotal', 'orderNumber'] as const;

// ───────── List ─────────

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00+05:30`)))
  .optional()
  .catch(undefined);

const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(ORDER_STATUSES).optional().catch(undefined),
  /** paid = payment confirmed; unpaid; refunded = has a processed refund; failed = a payment attempt failed. */
  payment: z.enum(['paid', 'unpaid', 'refunded', 'failed']).optional().catch(undefined),
  /** A 6-digit pincode, or a state name. */
  place: z.string().trim().max(60).optional().catch(undefined),
  from: day,
  to: day,
  sort: z.enum(ORDER_SORTS).catch('placedAt'),
  dir: z.enum(['asc', 'desc']).catch('desc'),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type OrderListQuery = z.infer<typeof listQuerySchema>;

export function parseOrderListQuery(raw: Record<string, string | string[] | undefined>): OrderListQuery {
  const flat = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, (Array.isArray(v) ? v[0] : v) || undefined]));
  return listQuerySchema.parse(flat);
}

/** Dates are days in India time: from = start of that day, to = end of that day. */
const istStart = (d: string) => new Date(`${d}T00:00:00+05:30`);

export function orderListWhere(q: Pick<OrderListQuery, 'q' | 'status' | 'from' | 'to' | 'payment' | 'place'>): Prisma.OrderWhereInput {
  const where: Prisma.OrderWhereInput = {};
  const and: Prisma.OrderWhereInput[] = [];
  if (q.status) where.status = q.status;
  if (q.payment === 'paid') where.paidAt = { not: null };
  if (q.payment === 'unpaid') where.paidAt = null;
  if (q.payment === 'refunded') and.push({ refunds: { some: { status: 'PROCESSED' } } });
  if (q.payment === 'failed') and.push({ payments: { some: { status: 'FAILED' } } });
  if (q.place) {
    if (/^\d{6}$/.test(q.place)) and.push({ shippingAddress: { path: ['pincode'], equals: q.place } });
    else and.push({ shippingAddress: { path: ['state'], equals: findState(q.place)?.name ?? q.place } });
  }
  if (and.length) where.AND = and;
  if (q.from || q.to) {
    where.placedAt = {
      ...(q.from ? { gte: istStart(q.from) } : {}),
      ...(q.to ? { lt: new Date(istStart(q.to).getTime() + 86_400_000) } : {}),
    };
  }
  if (q.q) {
    const term = q.q;
    const digits = term.replace(/\D/g, '');
    where.OR = [
      { orderNumber: { contains: term, mode: 'insensitive' } },
      { email: { contains: term, mode: 'insensitive' } },
      { shippingAddress: { path: ['fullName'], string_contains: term } },
      { invoice: { invoiceNumber: { contains: term, mode: 'insensitive' } } },
      { trackingNumber: { contains: term, mode: 'insensitive' } },
      ...(digits.length >= 4 ? [{ phone: { contains: digits.slice(-10) } }] : []),
    ];
  }
  return where;
}

export async function listOrders(query: OrderListQuery) {
  const where = orderListWhere(query);
  const [rows, total, counts] = await Promise.all([
    db.order.findMany({
      where,
      orderBy: [{ [query.sort]: query.dir }, { id: 'desc' }],
      skip: (query.page - 1) * ORDERS_PAGE_SIZE,
      take: ORDERS_PAGE_SIZE,
      select: {
        id: true,
        orderNumber: true,
        placedAt: true,
        status: true,
        email: true,
        phone: true,
        grandTotal: true,
        shippingAddress: true,
        userId: true,
        _count: { select: { items: true } },
        refundRequests: { where: { status: 'REQUESTED' }, select: { id: true } },
      },
    }),
    db.order.count({ where }),
    db.order.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  const byStatus = Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Partial<Record<OrderStatus, number>>;
  return { rows, total, byStatus };
}

export type AddressSnapshot = { fullName?: string; phone?: string; line1?: string; line2?: string | null; landmark?: string | null; city?: string; state?: string; pincode?: string };
export const addressOf = (v: unknown): AddressSnapshot => (v && typeof v === 'object' ? (v as AddressSnapshot) : {});

// ───────── CSV export ─────────

const rupees = (paise: number) => Number((paise / 100).toFixed(2));
const istDateTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });

/** The filtered orders as CSV (one row per order, amounts in rupees). Audited: it contains personal data. */
export async function exportOrdersCsv(query: OrderListQuery, actor: Actor): Promise<{ csv: string; rows: number; truncated: boolean }> {
  const where = orderListWhere(query);
  const orders = await db.order.findMany({
    where,
    orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
    take: EXPORT_MAX_ROWS + 1,
    select: {
      orderNumber: true,
      placedAt: true,
      status: true,
      email: true,
      phone: true,
      shippingAddress: true,
      placeOfSupply: true,
      subtotal: true,
      discountTotal: true,
      shippingTotal: true,
      taxableTotal: true,
      cgstTotal: true,
      sgstTotal: true,
      igstTotal: true,
      taxTotal: true,
      grandTotal: true,
      courierName: true,
      trackingNumber: true,
      invoice: { select: { invoiceNumber: true } },
      refunds: { where: { status: 'PROCESSED' }, select: { amount: true } },
      _count: { select: { items: true } },
    },
  });
  const truncated = orders.length > EXPORT_MAX_ROWS;
  const list = orders.slice(0, EXPORT_MAX_ROWS);
  const header: CsvCell[] = [
    'Order number', 'Placed (IST)', 'Status', 'Invoice number', 'Customer', 'Email', 'Phone', 'City', 'State', 'Pincode', 'Place of supply',
    'Lines', 'Subtotal', 'Discount', 'Shipping', 'Taxable value', 'CGST', 'SGST', 'IGST', 'GST total', 'Grand total', 'Refunded', 'Courier', 'Tracking number',
  ];
  const rows: CsvCell[][] = list.map((o) => {
    const a = addressOf(o.shippingAddress);
    return [
      o.orderNumber, istDateTime.format(o.placedAt), o.status, o.invoice?.invoiceNumber ?? '', a.fullName ?? '', o.email, o.phone, a.city ?? '', a.state ?? '', a.pincode ?? '',
      o.placeOfSupply ?? '', o._count.items, rupees(o.subtotal), rupees(o.discountTotal), rupees(o.shippingTotal), rupees(o.taxableTotal), rupees(o.cgstTotal),
      rupees(o.sgstTotal), rupees(o.igstTotal), rupees(o.taxTotal), rupees(o.grandTotal), rupees(o.refunds.reduce((s, r) => s + r.amount, 0)), o.courierName ?? '', o.trackingNumber ?? '',
    ];
  });
  await logAudit({
    actor,
    action: 'order.export',
    entity: 'Order',
    entityId: 'export',
    after: { filters: { q: query.q ?? null, status: query.status ?? null, payment: query.payment ?? null, place: query.place ?? null, from: query.from ?? null, to: query.to ?? null }, rows: list.length, truncated },
  });
  return { csv: toCsv([header, ...rows]), rows: list.length, truncated };
}

// ───────── One order ─────────

export async function getAdminOrder(orderNumber: string) {
  if (!ORDER_NUMBER_PATTERN.test(orderNumber)) return null;
  return db.order.findUnique({
    where: { orderNumber },
    include: {
      items: { orderBy: { createdAt: 'asc' } },
      statusHistory: { orderBy: { createdAt: 'asc' }, include: { changedBy: { select: { name: true, email: true } } } },
      payments: { orderBy: { createdAt: 'asc' }, select: { id: true, status: true, amount: true, method: true, razorpayOrderId: true, razorpayPaymentId: true, capturedAt: true, createdAt: true, errorDescription: true } },
      refunds: { orderBy: { createdAt: 'asc' }, include: { createdBy: { select: { name: true, email: true } } } },
      refundRequests: { orderBy: { createdAt: 'desc' }, include: { requestedBy: { select: { name: true, email: true } }, decidedBy: { select: { name: true, email: true } } } },
      internalNotes: { orderBy: { createdAt: 'desc' }, include: { author: { select: { name: true, email: true } } } },
      invoice: { select: { invoiceNumber: true, issuedAt: true } },
      user: { select: { id: true, name: true, email: true, deletedAt: true } },
      paymentIssues: { where: { resolvedAt: null }, select: { id: true, kind: true, message: true } },
      returns: { orderBy: { createdAt: 'desc' }, select: { id: true, number: true, type: true, status: true } },
      exchangeFor: { select: { id: true, number: true, order: { select: { orderNumber: true } } } },
    },
  });
}
export type AdminOrder = NonNullable<Awaited<ReturnType<typeof getAdminOrder>>>;

// ───────── Status changes ─────────

const text = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined);

export const statusChangeSchema = z.strictObject({
  orderNumber: z.string().regex(ORDER_NUMBER_PATTERN),
  /** The status the form was showing; if the order moved on meanwhile, the change is refused. */
  from: z.enum(ORDER_STATUSES),
  to: z.enum(ORDER_STATUSES),
  note: text(500),
  courierName: text(60),
  trackingNumber: text(40),
  /** RETURNED: put the items back in stock (uncheck for damaged returns). */
  restock: z.boolean().optional(),
  /** Cancelling a paid order: ADMINs can refund the full amount at once. */
  refundNow: z.boolean().optional(),
});
export type StatusChangeInput = z.input<typeof statusChangeSchema>;

export type AdminResult<T = object> = ({ ok: true; message: string } & T) | { ok: false; status: number; message: string; field?: string };

type OrderRow = { id: string; orderNumber: string; status: OrderStatus; email: string; grandTotal: number; userId: string | null; courierName: string | null; trackingNumber: string | null };

async function lockOrderByNumber(tx: Tx, orderNumber: string): Promise<OrderRow | undefined> {
  const rows = await tx.$queryRaw<OrderRow[]>`
    SELECT "id", "orderNumber", "status", "email", "grandTotal", "userId", "courierName", "trackingNumber"
    FROM "Order" WHERE "orderNumber" = ${orderNumber} FOR UPDATE`;
  return rows[0];
}

/** Puts every line of a paid order back in stock, as RETURN movements (variants locked in id order). */
async function restockOrder(tx: Tx, orderId: string, actorId: string) {
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { variantId: true, quantity: true }, orderBy: { variantId: 'asc' } });
  const ids = [...new Set(items.map((i) => i.variantId))];
  await tx.$queryRaw`SELECT "id" FROM "ProductVariant" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
  for (const i of items) {
    await tx.$executeRaw`UPDATE "ProductVariant" SET "stock" = "stock" + ${i.quantity}, "updatedAt" = now() WHERE "id" = ${i.variantId}`;
  }
  await tx.stockMovement.createMany({ data: items.map((i) => ({ variantId: i.variantId, change: i.quantity, reason: 'RETURN' as const, refType: 'Order', refId: orderId, createdById: actorId })) });
  return items.reduce((s, i) => s + i.quantity, 0);
}

/**
 * THE way staff change an order's status. Checks the transition table and the permission for that
 * specific change, locks the order row, refuses if it moved on, applies side effects (tracking, stock,
 * refund request), writes the status history and the audit log in the same transaction.
 */
export async function adminChangeOrderStatus(
  actor: Actor,
  raw: unknown,
): Promise<AdminResult<{ refundRequestId?: string; status: OrderStatus }>> {
  const parsed = statusChangeSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, status: 400, message: 'Invalid request.' };
  const input = parsed.data;

  const rule = staffTransition(input.from, input.to);
  if (!rule) return { ok: false, status: 400, message: `An order can’t be moved from ${input.from} to ${input.to} by hand.` };
  if (!can(actor, rule.permission)) return { ok: false, status: 403, message: 'You don’t have permission to make this change.' };
  if (input.refundNow && !can(actor, 'refunds.issue')) return { ok: false, status: 403, message: 'Only admins can issue refunds.' };

  let courier: string | undefined;
  let awb: string | undefined;
  if (rule.needsTracking) {
    courier = input.courierName;
    awb = input.trackingNumber?.toUpperCase();
    if (!courier || !COURIER_PATTERN.test(courier)) return { ok: false, status: 400, field: 'courierName', message: 'Enter the courier’s name.' };
    if (!awb || !TRACKING_PATTERN.test(awb)) return { ok: false, status: 400, field: 'trackingNumber', message: 'Enter the tracking (AWB) number: 4–40 letters, digits or dashes.' };
  }

  const out = await db.$transaction(async (tx): Promise<AdminResult<{ refundRequestId?: string; status: OrderStatus }>> => {
    const order = await lockOrderByNumber(tx, input.orderNumber);
    if (!order) return { ok: false, status: 404, message: 'Order not found.' };
    if (order.status !== input.from) {
      return { ok: false, status: 409, message: `This order is now ${order.status} (someone else changed it). Reload to see the latest.` };
    }
    const note = input.note ?? rule.label;
    let refundRequestId: string | undefined;
    const audit: Record<string, unknown> = {};
    let paid = false;

    if (input.to === 'CANCELLED' && order.status === 'PENDING') {
      // Unpaid: give back the reserved stock. A payment arriving later is refunded automatically.
      await releasePendingOrder(tx, order.id, `Cancelled by the store: ${note}`, 'ADMIN', actor.id);
    } else if (input.to === 'CANCELLED') {
      // Paid: cancel, put the stock back (RETURN movements), and open a refund request for the money.
      paid = true;
      await changeOrderStatus(tx, order, 'CANCELLED', { note: `Cancelled by the store: ${note}`, changedById: actor.id, extra: { cancelReason: 'ADMIN' } });
      audit.restockedUnits = await restockOrder(tx, order.id, actor.id);
      const refundable = (await refundableFor(tx, order.id)).total;
      const open = await tx.refundRequest.findFirst({ where: { orderId: order.id, status: { in: ['REQUESTED', 'APPROVED'] } }, select: { id: true } });
      if (open) refundRequestId = open.id;
      else if (refundable > 0) {
        const req = await tx.refundRequest.create({ data: { orderId: order.id, amount: refundable, reason: `Cancelled by the store: ${note}`, requestedById: actor.id } });
        refundRequestId = req.id;
      }
      audit.refundRequestId = refundRequestId ?? null;
    } else {
      const extra: Prisma.OrderUpdateManyMutationInput = {};
      if (rule.needsTracking) Object.assign(extra, { courierName: courier, trackingNumber: awb });
      const moved = await changeOrderStatus(tx, order, input.to, { note, changedById: actor.id, extra });
      if (!moved) return { ok: false, status: 409, message: 'This order changed meanwhile. Reload to see the latest.' };
      if (input.to === 'RETURNED' && input.restock) audit.restockedUnits = await restockOrder(tx, order.id, actor.id);
    }

    // Customer emails are queued with the change and sent after commit.
    if (input.to === 'SHIPPED') await queueOrderShipped(tx, order.id);
    if (input.to === 'DELIVERED') await queueOrderDelivered(tx, order.id);
    if (input.to === 'CANCELLED') await queueOrderCancelled(tx, order.id, { paid, byStore: true });

    await logAudit({
      actor,
      action: 'order.status.change',
      entity: 'Order',
      entityId: order.id,
      before: { orderNumber: order.orderNumber, status: order.status, courierName: order.courierName, trackingNumber: order.trackingNumber },
      after: { status: input.to, note, ...(rule.needsTracking ? { courierName: courier, trackingNumber: awb } : {}), ...audit },
      tx,
    });
    return { ok: true, message: `Order moved to ${input.to}.`, status: input.to, refundRequestId };
  });

  if (!out.ok) return out;
  await kickEmails();
  return out;
}

// ───────── Tracking fix (already shipped) ─────────

export const trackingSchema = z.strictObject({
  orderNumber: z.string().regex(ORDER_NUMBER_PATTERN),
  courierName: z.string().trim().regex(COURIER_PATTERN, { error: 'Enter the courier’s name.' }),
  trackingNumber: z.string().trim().toUpperCase().regex(TRACKING_PATTERN, { error: 'Enter the tracking (AWB) number: 4–40 letters, digits or dashes.' }),
});

/** Corrects the courier or AWB of a shipped order (typos happen). */
export async function updateTracking(actor: Actor, raw: unknown): Promise<AdminResult> {
  const parsed = trackingSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, status: 400, message: issue?.message ?? 'Invalid request.', field: issue?.path[0]?.toString() };
  }
  const { orderNumber, courierName, trackingNumber } = parsed.data;
  return db.$transaction(async (tx): Promise<AdminResult> => {
    const order = await lockOrderByNumber(tx, orderNumber);
    if (!order) return { ok: false, status: 404, message: 'Order not found.' };
    if (!['SHIPPED', 'DELIVERED', 'RETURN_REQUESTED'].includes(order.status)) return { ok: false, status: 409, message: 'Tracking can only be edited after the order has shipped.' };
    if (order.courierName === courierName && order.trackingNumber === trackingNumber) return { ok: true, message: 'Nothing changed.' };
    await tx.order.update({ where: { id: order.id }, data: { courierName, trackingNumber } });
    await logAudit({ actor, action: 'order.tracking.update', entity: 'Order', entityId: order.id, before: { courierName: order.courierName, trackingNumber: order.trackingNumber }, after: { courierName, trackingNumber }, tx });
    return { ok: true, message: 'Tracking updated.' };
  });
}

// ───────── Internal notes ─────────

export const noteSchema = z.strictObject({
  orderNumber: z.string().regex(ORDER_NUMBER_PATTERN),
  body: z.string().trim().min(1, { error: 'Write a note first.' }).max(2000, { error: 'Keep notes under 2,000 characters.' }),
});

/** A staff-only note on an order (never shown to the customer). */
export async function addOrderNote(actor: Actor, raw: unknown): Promise<AdminResult> {
  const parsed = noteSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, status: 400, message: parsed.error.issues[0]?.message ?? 'Invalid request.', field: 'body' };
  const order = await db.order.findUnique({ where: { orderNumber: parsed.data.orderNumber }, select: { id: true } });
  if (!order) return { ok: false, status: 404, message: 'Order not found.' };
  await db.$transaction(async (tx) => {
    const note = await tx.orderNote.create({ data: { orderId: order.id, authorId: actor.id, body: parsed.data.body } });
    await logAudit({ actor, action: 'order.note.add', entity: 'Order', entityId: order.id, after: { noteId: note.id, body: parsed.data.body }, tx });
  });
  return { ok: true, message: 'Note added.' };
}
