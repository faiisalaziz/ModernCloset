'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { guardAction, isDenied } from '@/server/admin/guard';
import { deleteCoupon, saveCoupon, setCouponActive, type CouponFormValues } from '@/server/coupons/admin';

export type CouponFormState = { ok?: boolean; message?: string; errors?: Record<string, string>; conflict?: boolean; values?: CouponFormValues; at?: number };

const id = z.string().trim().min(1).max(40);

function readForm(fd: FormData): CouponFormValues {
  const get = (k: string) => (typeof fd.get(k) === 'string' ? (fd.get(k) as string) : '');
  const list = (k: string) => fd.getAll(k).filter((x): x is string => typeof x === 'string' && x.length > 0);
  return {
    code: get('code'),
    description: get('description'),
    type: get('type') === 'FLAT' ? 'FLAT' : 'PERCENT',
    value: get('value'),
    maxDiscount: get('maxDiscount'),
    minOrder: get('minOrder'),
    startsAt: get('startsAt'),
    endsAt: get('endsAt'),
    usageLimit: get('usageLimit'),
    perUserLimit: get('perUserLimit'),
    firstOrderOnly: fd.get('firstOrderOnly') === 'on',
    excludeDiscounted: fd.get('excludeDiscounted') === 'on',
    isActive: fd.get('isActive') === 'on',
    categoryIds: list('categoryIds'),
    productIds: list('productIds'),
  };
}

export async function saveCouponAction(_prev: CouponFormState, fd: FormData): Promise<CouponFormState> {
  const user = await guardAction('coupons.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const couponId = fd.get('id');
  const values = readForm(fd);
  const parsedId = couponId ? id.safeParse(couponId) : null;
  if (parsedId && !parsedId.success) return { ok: false, message: 'Invalid request.', at: Date.now() };
  const updatedAt = typeof fd.get('updatedAt') === 'string' ? (fd.get('updatedAt') as string) : undefined;
  const r = await saveCoupon(user, parsedId?.data ?? null, values, updatedAt);
  if (!r.ok) return { ok: false, message: r.message, errors: r.errors, conflict: r.conflict, values, at: Date.now() };
  revalidatePath('/admin/coupons');
  if (!parsedId) redirect(`/admin/coupons/${r.id}?created=1`);
  revalidatePath(`/admin/coupons/${r.id}`);
  return { ok: true, message: r.message, at: Date.now() };
}

export async function toggleCouponAction(fd: FormData): Promise<void> {
  const user = await guardAction('coupons.manage');
  if (isDenied(user)) return;
  const c = id.safeParse(fd.get('id'));
  if (!c.success) return;
  await setCouponActive(user, c.data, fd.get('active') === 'true');
  revalidatePath('/admin/coupons');
  revalidatePath(`/admin/coupons/${c.data}`);
}

export async function deleteCouponAction(couponId: string): Promise<{ ok: boolean; message: string }> {
  const user = await guardAction('coupons.manage');
  if (isDenied(user)) return user;
  const c = id.safeParse(couponId);
  if (!c.success) return { ok: false, message: 'Invalid request.' };
  const r = await deleteCoupon(user, c.data);
  revalidatePath('/admin/coupons');
  return r;
}
