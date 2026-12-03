'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { guardAction, isDenied } from '@/server/admin/guard';
import { deleteStore, saveStore } from '@/server/content/stores';

export type StoreState = { ok?: boolean; message?: string; errors?: Record<string, string>; at?: number };
const idSchema = z.string().trim().min(1).max(40);

export async function saveStoreAction(_prev: StoreState, fd: FormData): Promise<StoreState> {
  const user = await guardAction('content.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const get = (k: string) => (typeof fd.get(k) === 'string' ? (fd.get(k) as string) : '');
  const rawId = fd.get('id');
  const id = rawId ? idSchema.safeParse(rawId) : null;
  if (id && !id.success) return { ok: false, message: 'Invalid request.', at: Date.now() };
  const r = await saveStore(user, id?.data ?? null, {
    name: get('name'),
    line1: get('line1'),
    line2: get('line2'),
    city: get('city'),
    state: get('state'),
    pincode: get('pincode'),
    phone: get('phone'),
    hours: get('hours'),
    mapUrl: get('mapUrl'),
    isActive: fd.get('isActive') === 'on',
    sortOrder: get('sortOrder'),
  });
  if (r.ok) revalidatePath('/admin/stores');
  return { ok: r.ok, message: r.message, errors: r.ok ? undefined : r.errors, at: Date.now() };
}

export async function deleteStoreAction(idRaw: string): Promise<{ ok: boolean; message: string }> {
  const user = await guardAction('content.manage');
  if (isDenied(user)) return user;
  const id = idSchema.safeParse(idRaw);
  if (!id.success) return { ok: false, message: 'Invalid request.' };
  const r = await deleteStore(user, id.data);
  if (r.ok) revalidatePath('/admin/stores');
  return { ok: r.ok, message: r.message };
}
