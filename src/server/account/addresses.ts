// The address book. Same rules as checkout (format, serviceable pincode, state matches pincode).
// Every read and write is scoped to the owner: { id, userId }.

import { z } from 'zod';
import { db } from '@/lib/db';
import { addressSchema } from '@/lib/checkout/validation';
import { checkDeliverable } from '@/server/shipping/deliverable';

export const MAX_ADDRESSES = 10;

export type AddressResult = { ok: true; message: string } | { ok: false; status: number; message: string; fields?: Record<string, string> };

const idSchema = z.string().trim().min(1).max(40);

export async function listMyAddresses(userId: string) {
  return db.address.findMany({ where: { userId }, orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }] });
}

/** Create (id null) or update the customer's own address. */
export async function saveMyAddress(userId: string, id: string | null, raw: Record<string, unknown>, makeDefault = false): Promise<AddressResult> {
  const parsed = addressSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const i of parsed.error.issues) fields[String(i.path[0] ?? 'form')] ??= i.message;
    return { ok: false, status: 400, message: 'Please check the highlighted fields.', fields };
  }
  const a = parsed.data;
  const d = await checkDeliverable(a.pincode, a.state);
  if (!d.ok) return { ok: false, status: 422, message: d.message, fields: { [d.field]: d.fieldMessage } };

  if (id !== null && !idSchema.safeParse(id).success) return { ok: false, status: 404, message: 'Address not found.' };

  return db.$transaction(async (tx): Promise<AddressResult> => {
    if (id) {
      const { count } = await tx.address.updateMany({ where: { id, userId }, data: { ...a } });
      if (count === 0) return { ok: false, status: 404, message: 'Address not found.' };
    } else {
      const n = await tx.address.count({ where: { userId } });
      if (n >= MAX_ADDRESSES) return { ok: false, status: 409, message: `You can save up to ${MAX_ADDRESSES} addresses. Delete one first.` };
      const created = await tx.address.create({ data: { userId, ...a, isDefault: n === 0 } });
      id = created.id;
    }
    if (makeDefault) await setDefault(tx, userId, id);
    return { ok: true, message: 'Address saved.' };
  });
}

async function setDefault(tx: Parameters<Parameters<typeof db.$transaction>[0]>[0], userId: string, id: string) {
  await tx.address.updateMany({ where: { userId, isDefault: true, NOT: { id } }, data: { isDefault: false } });
  await tx.address.updateMany({ where: { id, userId }, data: { isDefault: true } });
}

export async function setMyDefaultAddress(userId: string, id: unknown): Promise<AddressResult> {
  const ok = idSchema.safeParse(id);
  if (!ok.success) return { ok: false, status: 404, message: 'Address not found.' };
  return db.$transaction(async (tx): Promise<AddressResult> => {
    const mine = await tx.address.findFirst({ where: { id: ok.data, userId }, select: { id: true } });
    if (!mine) return { ok: false, status: 404, message: 'Address not found.' };
    await setDefault(tx, userId, mine.id);
    return { ok: true, message: 'Default address updated.' };
  });
}

export async function deleteMyAddress(userId: string, id: unknown): Promise<AddressResult> {
  const ok = idSchema.safeParse(id);
  if (!ok.success) return { ok: false, status: 404, message: 'Address not found.' };
  return db.$transaction(async (tx): Promise<AddressResult> => {
    const mine = await tx.address.findFirst({ where: { id: ok.data, userId }, select: { id: true, isDefault: true } });
    if (!mine) return { ok: false, status: 404, message: 'Address not found.' };
    await tx.address.delete({ where: { id: mine.id } });
    if (mine.isDefault) {
      const next = await tx.address.findFirst({ where: { userId }, orderBy: { updatedAt: 'desc' }, select: { id: true } });
      if (next) await tx.address.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    return { ok: true, message: 'Address deleted.' };
  });
}
