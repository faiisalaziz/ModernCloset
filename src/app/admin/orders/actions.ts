'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db';
import { paiseToRupeesInput } from '@/lib/money';
import { guardAction, isDenied } from '@/server/admin/guard';
import { addOrderNote, adminChangeOrderStatus, updateTracking } from '@/server/orders/admin';
import { issueRefund, rejectRefundRequest } from '@/server/payments/admin-refund';

// Each action: permission first (the services check the finer rules again), then the service.

export type OrderActionState = { ok?: boolean; message?: string; field?: string; at?: number };

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === 'string' ? v : undefined;
};

function refresh(orderNumber: string | undefined) {
  if (orderNumber) revalidatePath(`/admin/orders/${orderNumber}`);
  revalidatePath('/admin/orders');
}

export async function changeStatusAction(_prev: OrderActionState, fd: FormData): Promise<OrderActionState> {
  const user = await guardAction('orders.manage');
  if (isDenied(user)) return user;
  const orderNumber = str(fd, 'orderNumber');
  const refundNow = fd.get('refundNow') === 'on';
  const r = await adminChangeOrderStatus(user, {
    orderNumber,
    from: str(fd, 'from'),
    to: str(fd, 'to'),
    note: str(fd, 'note'),
    courierName: str(fd, 'courierName'),
    trackingNumber: str(fd, 'trackingNumber'),
    restock: fd.get('restock') === 'on',
    refundNow,
  });
  if (!r.ok) return { ok: false, message: r.message, field: r.field, at: Date.now() };

  let message = r.message;
  if (refundNow && r.refundRequestId && orderNumber) {
    // "Cancel and refund now" (ADMIN): approve the refund request that the cancel just opened.
    const req = await db.refundRequest.findUnique({ where: { id: r.refundRequestId }, select: { amount: true } });
    const refund = req
      ? await issueRefund(user, { orderNumber, amount: paiseToRupeesInput(req.amount), reason: 'Order cancelled by the store', idempotencyKey: randomUUID(), requestId: r.refundRequestId })
      : null;
    message = refund?.ok ? `${message} ${refund.message}` : `${message} The refund didn’t go through: ${refund?.message ?? 'request not found.'} You can retry from the refund panel.`;
  } else if (r.refundRequestId) {
    message = `${message} A refund request was opened for an admin to approve.`;
  }
  refresh(orderNumber);
  return { ok: true, message, at: Date.now() };
}

export async function updateTrackingAction(_prev: OrderActionState, fd: FormData): Promise<OrderActionState> {
  const user = await guardAction('orders.manage');
  if (isDenied(user)) return user;
  const orderNumber = str(fd, 'orderNumber');
  const r = await updateTracking(user, { orderNumber, courierName: str(fd, 'courierName'), trackingNumber: str(fd, 'trackingNumber') });
  if (r.ok) refresh(orderNumber);
  return { ok: r.ok, message: r.message, field: r.ok ? undefined : r.field, at: Date.now() };
}

export async function addNoteAction(_prev: OrderActionState, fd: FormData): Promise<OrderActionState> {
  const user = await guardAction('orders.manage');
  if (isDenied(user)) return user;
  const orderNumber = str(fd, 'orderNumber');
  const r = await addOrderNote(user, { orderNumber, body: str(fd, 'body') });
  if (r.ok) refresh(orderNumber);
  return { ok: r.ok, message: r.message, field: r.ok ? undefined : r.field, at: Date.now() };
}

export async function issueRefundAction(_prev: OrderActionState, fd: FormData): Promise<OrderActionState> {
  const user = await guardAction('refunds.issue');
  if (isDenied(user)) return user;
  const orderNumber = str(fd, 'orderNumber');
  const requestId = str(fd, 'requestId') || undefined;
  const r = await issueRefund(user, { orderNumber, amount: str(fd, 'amount'), reason: str(fd, 'reason'), idempotencyKey: str(fd, 'idempotencyKey'), ...(requestId ? { requestId } : {}) });
  refresh(orderNumber);
  return { ok: r.ok, message: r.message, field: r.ok ? undefined : r.field, at: Date.now() };
}

export async function rejectRefundAction(_prev: OrderActionState, fd: FormData): Promise<OrderActionState> {
  const user = await guardAction('refunds.issue');
  if (isDenied(user)) return user;
  const orderNumber = str(fd, 'orderNumber');
  const r = await rejectRefundRequest(user, { orderNumber, requestId: str(fd, 'requestId'), note: str(fd, 'note') });
  if (r.ok) refresh(orderNumber);
  return { ok: r.ok, message: r.message, at: Date.now() };
}
