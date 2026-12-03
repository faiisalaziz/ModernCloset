'use server';

import { revalidatePath } from 'next/cache';
import { guardAction, isDenied } from '@/server/admin/guard';
import { approveReturn, closeReturn, receiveReturn, refundReturn, rejectReturn, switchToRefund } from '@/server/returns/admin';

export type ReturnActionState = { ok?: boolean; message?: string; field?: string; at?: number };

const str = (fd: FormData, k: string) => (typeof fd.get(k) === 'string' ? (fd.get(k) as string) : undefined);

function done(id: string | undefined, r: { ok: boolean; message: string; field?: string }): ReturnActionState {
  if (r.ok) {
    revalidatePath('/admin/returns');
    if (id) revalidatePath(`/admin/returns/${id}`);
    revalidatePath('/admin/orders');
  }
  return { ok: r.ok, message: r.message, field: r.ok ? undefined : r.field, at: Date.now() };
}

export async function approveReturnAction(_prev: ReturnActionState, fd: FormData): Promise<ReturnActionState> {
  const user = await guardAction('returns.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const id = str(fd, 'id');
  return done(id, await approveReturn(user, { id, method: str(fd, 'method'), courierName: str(fd, 'courierName'), trackingNumber: str(fd, 'trackingNumber') }));
}

export async function rejectReturnAction(_prev: ReturnActionState, fd: FormData): Promise<ReturnActionState> {
  const user = await guardAction('returns.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const id = str(fd, 'id');
  return done(id, await rejectReturn(user, { id, reason: str(fd, 'reason') }));
}

export async function switchToRefundAction(_prev: ReturnActionState, fd: FormData): Promise<ReturnActionState> {
  const user = await guardAction('returns.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const id = str(fd, 'id');
  return done(id, await switchToRefund(user, { id }));
}

export async function receiveReturnAction(_prev: ReturnActionState, fd: FormData): Promise<ReturnActionState> {
  const user = await guardAction('returns.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const id = str(fd, 'id');
  const items = fd
    .getAll('itemId')
    .filter((x): x is string => typeof x === 'string')
    .map((itemId) => ({ id: itemId, outcome: str(fd, `outcome-${itemId}`), note: str(fd, `note-${itemId}`) }));
  return done(id, await receiveReturn(user, { id, items }));
}

export async function refundReturnAction(_prev: ReturnActionState, fd: FormData): Promise<ReturnActionState> {
  const user = await guardAction('refunds.issue');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const id = str(fd, 'id');
  return done(id, await refundReturn(user, { id, idempotencyKey: str(fd, 'idempotencyKey') }));
}

export async function closeReturnAction(_prev: ReturnActionState, fd: FormData): Promise<ReturnActionState> {
  const user = await guardAction('returns.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const id = str(fd, 'id');
  return done(id, await closeReturn(user, { id }));
}
