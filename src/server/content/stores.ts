// Physical stores for the /stores page. Admin › Stores (content.manage). Every change is audited.
import { revalidateTag, unstable_cache } from 'next/cache';
import { z } from 'zod';
import { db } from '@/lib/db';
import { findState } from '@/lib/india';
import { logAudit } from '@/server/audit';

const optional = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, { error: message })
    .transform((s) => s || null);

export const storeSchema = z.strictObject({
  name: z.string().trim().min(1, { error: 'Enter the store name.' }).max(80, { error: 'Use 80 characters or fewer.' }),
  line1: z.string().trim().min(1, { error: 'Enter the address.' }).max(160, { error: 'Use 160 characters or fewer.' }),
  line2: optional(160, 'Use 160 characters or fewer.'),
  city: z.string().trim().min(1, { error: 'Enter the city.' }).max(60),
  state: z
    .string()
    .trim()
    .transform((s, ctx) => {
      const st = findState(s);
      if (!st) {
        ctx.addIssue({ code: 'custom', message: 'Choose a state from the list.' });
        return z.NEVER;
      }
      return st.name;
    }),
  pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, { error: 'Enter a 6-digit pincode.' }),
  phone: optional(20, 'Enter a valid phone number.').refine((s) => s === null || /^\+?[0-9][0-9 -]{6,18}$/.test(s), { error: 'Enter a valid phone number.' }),
  hours: optional(300, 'Use 300 characters or fewer.'),
  mapUrl: optional(500, 'That link is too long.').refine((s) => s === null || /^https:\/\/[^\s"<>]+$/.test(s), { error: 'Paste the https:// link to the shop on a map.' }),
  isActive: z.boolean(),
  sortOrder: z
    .string()
    .trim()
    .regex(/^-?\d{0,4}$/, { error: 'Enter a whole number.' })
    .transform((s) => Number(s || 0)),
});
export type StoreInput = z.input<typeof storeSchema>;
export type StoreResult = { ok: true; message: string; id?: string } | { ok: false; message: string; errors?: Record<string, string> };

const activeWhere = { isActive: true };
const ORDER = [{ sortOrder: 'asc' as const }, { city: 'asc' as const }, { name: 'asc' as const }];

export async function loadActiveStores() {
  return db.store.findMany({ where: activeWhere, orderBy: ORDER });
}
/** Public list, cached (tag `stores`). */
export const getActiveStores = unstable_cache(loadActiveStores, ['active-stores'], { tags: ['stores'], revalidate: 300 });

export async function listAllStores() {
  return db.store.findMany({ orderBy: ORDER });
}

function refresh() {
  try {
    revalidateTag('stores', 'max');
  } catch {
    // outside a request (tests, scripts)
  }
}

export async function saveStore(actor: { id: string }, id: string | null, raw: unknown): Promise<StoreResult> {
  const p = storeSchema.safeParse(raw);
  if (!p.success) {
    const errors: Record<string, string> = {};
    for (const i of p.error.issues) errors[String(i.path[0] ?? 'form')] ??= i.message;
    return { ok: false, message: 'Please fix the highlighted fields.', errors };
  }
  const data = p.data;
  const r = await db.$transaction(async (tx): Promise<StoreResult> => {
    if (!id) {
      const created = await tx.store.create({ data });
      await logAudit({ tx, actor, action: 'store.create', entity: 'Store', entityId: created.id, after: data });
      return { ok: true, message: 'Store added.', id: created.id };
    }
    const before = await tx.store.findUnique({ where: { id } });
    if (!before) return { ok: false, message: 'That store no longer exists.' };
    await tx.store.update({ where: { id }, data });
    await logAudit({ tx, actor, action: 'store.update', entity: 'Store', entityId: id, before, after: data });
    return { ok: true, message: 'Store saved.', id };
  });
  if (r.ok) refresh();
  return r;
}

export async function deleteStore(actor: { id: string }, id: string): Promise<StoreResult> {
  const r = await db.$transaction(async (tx): Promise<StoreResult> => {
    const before = await tx.store.findUnique({ where: { id } });
    if (!before) return { ok: false, message: 'Already deleted.' };
    await tx.store.delete({ where: { id } });
    await logAudit({ tx, actor, action: 'store.delete', entity: 'Store', entityId: id, before });
    return { ok: true, message: 'Store deleted.' };
  });
  if (r.ok) refresh();
  return r;
}

/** A Google Maps search link when the admin didn't paste one. */
export function mapLink(s: { name: string; line1: string; city: string; pincode: string; mapUrl: string | null }) {
  return s.mapUrl ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name}, ${s.line1}, ${s.city} ${s.pincode}`)}`;
}
