// Refunds issued by an ADMIN (`refunds.issue`): full or partial, and approving/rejecting the refund
// requests created when a paid order is cancelled. Limits are enforced here, never by the form:
//   refundable = captured payments − refunds that are pending or processed.
// The order and payment rows are locked while the Refund row is created, and every submit carries an
// idempotency key, so a double click or two admins at once can never refund more than was paid.

import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { formatINR, rupeesToPaise } from '@/lib/money';
import { can } from '@/lib/permissions';
import { logAudit } from '@/server/audit';
import type { CurrentUser } from '@/server/auth/session';
import { ORDER_NUMBER_PATTERN } from '@/server/orders/number';
import { kickEmails } from '@/server/email/outbox';
import { flagPaymentIssue } from './issues';
import { gateway, GatewayError } from './razorpay';
import { applyRefundStatus } from './refund';

type Client = Prisma.TransactionClient | typeof db;
type Actor = Pick<CurrentUser, 'id' | 'role'>;

export type Refundable = {
  total: number;
  payments: { id: string; razorpayPaymentId: string | null; captured: number; refunded: number; available: number }[];
};

/** How much of an order's money can still be refunded, per captured payment. */
export async function refundableFor(client: Client, orderId: string): Promise<Refundable> {
  const payments = await client.payment.findMany({
    where: { orderId, status: { in: ['CAPTURED', 'REFUNDED'] } },
    orderBy: [{ capturedAt: 'asc' }, { id: 'asc' }],
    select: { id: true, razorpayPaymentId: true, amount: true, refunds: { where: { status: { in: ['PENDING', 'PROCESSED'] } }, select: { amount: true } } },
  });
  const list = payments.map((p) => {
    const refunded = p.refunds.reduce((s, r) => s + r.amount, 0);
    return { id: p.id, razorpayPaymentId: p.razorpayPaymentId, captured: p.amount, refunded, available: Math.max(0, p.amount - refunded) };
  });
  return { total: list.reduce((s, p) => s + p.available, 0), payments: list };
}

/** Pure check of a requested amount against what is left (unit-tested). */
export function checkRefundAmount(amount: number | null, refundable: Refundable): { ok: true; paymentId: string } | { ok: false; message: string } {
  if (amount === null || !Number.isInteger(amount) || amount <= 0) return { ok: false, message: 'Enter an amount above ₹0.' };
  if (refundable.total <= 0) return { ok: false, message: 'Nothing is left to refund on this order.' };
  if (amount > refundable.total) return { ok: false, message: `You can refund at most ${formatINR(refundable.total)}.` };
  // One Razorpay refund belongs to one payment.
  const p = refundable.payments.find((x) => x.available >= amount && x.razorpayPaymentId);
  if (!p) {
    const most = Math.max(0, ...refundable.payments.map((x) => x.available));
    return { ok: false, message: `One refund can be at most ${formatINR(most)} (the amount left on a single payment).` };
  }
  return { ok: true, paymentId: p.id };
}

export const refundSchema = z.strictObject({
  orderNumber: z.string().regex(ORDER_NUMBER_PATTERN),
  amount: z.string().trim().max(15),
  reason: z.string().trim().min(3, { error: 'Say why (customers see this in the Razorpay refund note).' }).max(200),
  idempotencyKey: z.uuid(),
  /** Set when approving a customer's/store's refund request. */
  requestId: z.string().trim().min(1).max(40).optional(),
  /** Set when refunding a received return (Admin › Returns); the return is linked to this refund. */
  returnRequestId: z.string().trim().min(1).max(40).optional(),
});

class RefundAbort extends Error {
  constructor(public result: RefundResult) {
    super('refund aborted');
  }
}

export type RefundResult = { ok: true; message: string; refundId: string } | { ok: false; status: number; message: string; field?: string };

export async function issueRefund(actor: Actor, raw: unknown): Promise<RefundResult> {
  if (!can(actor, 'refunds.issue')) return { ok: false, status: 403, message: 'Only admins can issue refunds.' };
  const parsed = refundSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, status: 400, message: issue?.message ?? 'Invalid request.', field: issue?.path[0]?.toString() };
  }
  const input = parsed.data;
  const amount = rupeesToPaise(input.amount);

  const again = await db.refund.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
  if (again) return { ok: true, message: 'This refund was already issued.', refundId: again.id };

  let start: { refundId: string; razorpayPaymentId: string; order: { id: string; orderNumber: string; email: string; grandTotal: number; userId: string | null } } | RefundResult;
  try {
    start = await db.$transaction(async (tx) => {
      const orders = await tx.$queryRaw<{ id: string; orderNumber: string; email: string; grandTotal: number; userId: string | null }[]>`
        SELECT "id", "orderNumber", "email", "grandTotal", "userId" FROM "Order" WHERE "orderNumber" = ${input.orderNumber} FOR UPDATE`;
      const order = orders[0];
      if (!order) return { ok: false as const, status: 404, message: 'Order not found.' };
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "orderId" = ${order.id} ORDER BY "id" FOR UPDATE`;

      const refundable = await refundableFor(tx, order.id);
      const check = checkRefundAmount(amount, refundable);
      if (!check.ok) return { ok: false as const, status: 400, message: check.message, field: 'amount' };
      const payment = refundable.payments.find((p) => p.id === check.paymentId)!;

      if (input.requestId) {
        const moved = await tx.refundRequest.updateMany({
          where: { id: input.requestId, orderId: order.id, status: 'REQUESTED' },
          data: { status: 'APPROVED', decidedById: actor.id, decidedAt: new Date() },
        });
        if (moved.count === 0) return { ok: false as const, status: 409, message: 'This refund request was already handled.' };
      }

      const refund = await tx.refund.create({
        data: { paymentId: payment.id, orderId: order.id, amount: amount!, reason: input.reason, createdById: actor.id, idempotencyKey: input.idempotencyKey },
      });
      if (input.returnRequestId) {
        const linked = await tx.returnRequest.updateMany({
          where: { id: input.returnRequestId, orderId: order.id, status: 'RECEIVED', refundId: null },
          data: { refundId: refund.id, refundAmount: amount! },
        });
        if (linked.count === 0) throw new RefundAbort({ ok: false, status: 409, message: 'This return was already refunded, or isn’t ready for a refund.' });
      }
      await logAudit({
        actor,
        action: 'refund.issue',
        entity: 'Order',
        entityId: order.id,
        before: { refundable: refundable.total },
        after: { refundId: refund.id, amount: refund.amount, paymentId: payment.id, reason: input.reason, requestId: input.requestId ?? null },
        tx,
      });
      return { refundId: refund.id, razorpayPaymentId: payment.razorpayPaymentId!, order };
    });
  } catch (e) {
    if (e instanceof RefundAbort) return e.result;
    // Same key submitted twice at the same moment: the unique index lets only one through.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const won = await db.refund.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (won) return { ok: true, message: 'This refund was already issued.', refundId: won.id };
    }
    throw e;
  }
  if ('ok' in start) return start;

  const { refundId, razorpayPaymentId, order } = start;
  try {
    const r = await gateway().createRefund(razorpayPaymentId, amount!, { orderNumber: order.orderNumber, reason: input.reason.slice(0, 200) });
    await db.refund.updateMany({ where: { id: refundId, razorpayRefundId: null }, data: { razorpayRefundId: r.id } });
    if (r.status === 'processed') await applyRefundStatus(refundId, 'PROCESSED');
    if (r.status === 'failed') throw new GatewayError('Razorpay reported the refund as failed.', 0);
  } catch (e) {
    await db.refund.updateMany({ where: { id: refundId, status: 'PENDING' }, data: { status: 'FAILED' } });
    // A return linked to this refund can be refunded again once the problem is fixed.
    await db.returnRequest.updateMany({ where: { refundId }, data: { refundId: null, refundAmount: null } });
    // The request can be approved again once the problem is fixed.
    if (input.requestId) await db.refundRequest.updateMany({ where: { id: input.requestId, status: 'APPROVED' }, data: { status: 'REQUESTED', decidedById: null, decidedAt: null } });
    const why = e instanceof GatewayError ? e.message : 'unexpected error';
    await flagPaymentIssue(db, { kind: 'REFUND_FAILED', message: `Refund of ${formatINR(amount!)} failed: ${why}`, orderId: order.id, receivedAmount: amount! });
    return { ok: false, status: 502, message: `Razorpay refused the refund: ${why} Nothing was refunded.` };
  }
  if (input.requestId) await db.refundRequest.updateMany({ where: { id: input.requestId, status: 'APPROVED' }, data: { status: 'COMPLETED' } });
  await kickEmails(); // the refund email is queued when Razorpay confirms it (see applyRefundStatus)
  return { ok: true, message: `Refund of ${formatINR(amount!)} started.`, refundId };
}

export const rejectSchema = z.strictObject({
  orderNumber: z.string().regex(ORDER_NUMBER_PATTERN),
  requestId: z.string().trim().min(1).max(40),
  note: z.string().trim().min(3, { error: 'Say why the refund is rejected.' }).max(300),
});

/** Rejects a refund request (e.g. the customer was refunded another way). The decision is audited. */
export async function rejectRefundRequest(actor: Actor, raw: unknown): Promise<{ ok: true; message: string } | { ok: false; status: number; message: string }> {
  if (!can(actor, 'refunds.issue')) return { ok: false, status: 403, message: 'Only admins can decide refunds.' };
  const parsed = rejectSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, status: 400, message: parsed.error.issues[0]?.message ?? 'Invalid request.' };
  const { orderNumber, requestId, note } = parsed.data;
  return db.$transaction(async (tx) => {
    const req = await tx.refundRequest.findFirst({ where: { id: requestId, order: { orderNumber } }, select: { id: true, orderId: true, status: true, amount: true } });
    if (!req) return { ok: false as const, status: 404, message: 'Refund request not found.' };
    const moved = await tx.refundRequest.updateMany({ where: { id: req.id, status: 'REQUESTED' }, data: { status: 'REJECTED', decidedById: actor.id, decidedAt: new Date(), decisionNote: note } });
    if (moved.count === 0) return { ok: false as const, status: 409, message: 'This refund request was already handled.' };
    await logAudit({ actor, action: 'refund.request.reject', entity: 'Order', entityId: req.orderId, before: { requestId: req.id, status: req.status }, after: { status: 'REJECTED', note }, tx });
    return { ok: true as const, message: 'Refund request rejected.' };
  });
}
