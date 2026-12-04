// Admin coupon management (ADMIN only: `coupons.manage`, checked by the actions). Every change is audited.
// Codes are stored upper-case, so they are unique whatever the case the shopper types.

import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { paiseToRupeesInput, rupeesToPaise } from '@/lib/money';
import { logAudit } from '@/server/audit';
import type { CurrentUser } from '@/server/auth/session';
import { COUPON_CODE_PATTERN } from './coupons';

type Actor = Pick<CurrentUser, 'id'>;

/** What the form shows and posts (text as typed). Dates are India time, "2026-12-20T10:00". */
export type CouponFormValues = {
  code: string;
  description: string;
  type: 'PERCENT' | 'FLAT';
  value: string;
  maxDiscount: string;
  minOrder: string;
  startsAt: string;
  endsAt: string;
  usageLimit: string;
  perUserLimit: string;
  firstOrderOnly: boolean;
  excludeDiscounted: boolean;
  isActive: boolean;
  categoryIds: string[];
  productIds: string[];
};

const LOCAL_DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const istInput = (v: string) => new Date(`${v}:00+05:30`);
/** Date → "2026-12-20T10:00" in India time, for the form. */
export function toIstInput(d: Date | null): string {
  if (!d) return '';
  return new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 16);
}

const optionalCount = (label: string) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (!v) return null;
      if (!/^\d{1,7}$/.test(v) || Number(v) < 1) {
        ctx.addIssue({ code: 'custom', message: `${label} must be a whole number of at least 1, or empty for no limit.` });
        return z.NEVER;
      }
      return Number(v);
    });

const optionalRupees = (label: string, allowZero = true) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (!v) return null;
      const p = rupeesToPaise(v);
      if (p === null || (!allowZero && p === 0)) {
        ctx.addIssue({ code: 'custom', message: `Enter ${label} in rupees, e.g. 500.` });
        return z.NEVER;
      }
      return p;
    });

const optionalDate = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (!v) return null;
    if (!LOCAL_DT.test(v) || Number.isNaN(istInput(v).getTime())) {
      ctx.addIssue({ code: 'custom', message: 'Pick a date and time.' });
      return z.NEVER;
    }
    return istInput(v);
  });

export const couponFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(COUPON_CODE_PATTERN, { error: '3–20 letters, digits, - or _, starting with a letter or digit (e.g. WELCOME10).' }),
    description: z.string().trim().max(200, { error: 'Keep it under 200 characters.' }),
    type: z.enum(['PERCENT', 'FLAT'], { error: 'Choose the type.' }),
    value: z.string().trim(),
    maxDiscount: optionalRupees('the maximum discount', false),
    minOrder: optionalRupees('the minimum order'),
    startsAt: optionalDate,
    endsAt: optionalDate,
    usageLimit: optionalCount('The total limit'),
    perUserLimit: optionalCount('The per-customer limit'),
    firstOrderOnly: z.boolean(),
    excludeDiscounted: z.boolean(),
    isActive: z.boolean(),
    categoryIds: z.array(z.string().trim().min(1).max(40)).max(200),
    productIds: z.array(z.string().trim().min(1).max(40)).max(500),
  })
  .transform((v, ctx) => {
    let value = 0;
    if (v.type === 'PERCENT') {
      const n = Number(v.value);
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(v.value) || n <= 0 || n > 100) {
        ctx.addIssue({ code: 'custom', path: ['value'], message: 'Enter a percentage between 0.01 and 100.' });
        return z.NEVER;
      }
      value = Math.round(n * 100); // basis points
    } else {
      const p = rupeesToPaise(v.value);
      if (p === null || p <= 0) {
        ctx.addIssue({ code: 'custom', path: ['value'], message: 'Enter the amount off in rupees, e.g. 200.' });
        return z.NEVER;
      }
      value = p;
    }
    if (v.type === 'FLAT' && v.maxDiscount !== null) {
      ctx.addIssue({ code: 'custom', path: ['maxDiscount'], message: 'A maximum discount only applies to percentage coupons.' });
      return z.NEVER;
    }
    if (v.startsAt && v.endsAt && v.endsAt <= v.startsAt) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'The end must be after the start.' });
      return z.NEVER;
    }
    if (v.usageLimit !== null && v.perUserLimit !== null && v.perUserLimit > v.usageLimit) {
      ctx.addIssue({ code: 'custom', path: ['perUserLimit'], message: 'The per-customer limit can’t be higher than the total limit.' });
      return z.NEVER;
    }
    return { ...v, value, description: v.description || null, minOrder: v.minOrder ?? 0 };
  });

export type CouponSaveResult = { ok: true; id: string; message: string } | { ok: false; message: string; errors?: Record<string, string>; conflict?: boolean };

function fieldErrors(e: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of e.issues) out[String(i.path[0] ?? 'form')] ??= i.message;
  return out;
}

async function checkScopes(client: Prisma.TransactionClient, categoryIds: string[], productIds: string[]): Promise<Record<string, string> | null> {
  const [cats, prods] = await Promise.all([
    categoryIds.length ? client.category.count({ where: { id: { in: categoryIds } } }) : 0,
    productIds.length ? client.product.count({ where: { id: { in: productIds } } }) : 0,
  ]);
  if (cats !== new Set(categoryIds).size) return { categoryIds: 'One of the categories no longer exists. Reload and try again.' };
  if (prods !== new Set(productIds).size) return { productIds: 'One of the products no longer exists. Reload and try again.' };
  return null;
}

const snapshot = (c: Prisma.CouponGetPayload<{ include: { categories: true; products: true } }>) => ({
  code: c.code,
  type: c.type,
  value: c.value,
  maxDiscount: c.maxDiscount,
  minOrderTotal: c.minOrderTotal,
  startsAt: c.startsAt,
  endsAt: c.endsAt,
  usageLimit: c.usageLimit,
  perUserLimit: c.perUserLimit,
  firstOrderOnly: c.firstOrderOnly,
  excludeDiscounted: c.excludeDiscounted,
  isActive: c.isActive,
  archivedAt: c.archivedAt,
  categoryIds: c.categories.map((x) => x.categoryId).sort(),
  productIds: c.products.map((x) => x.productId).sort(),
});

/** Create (id = null) or update a coupon. `updatedAt` = what the form loaded; a stale form gets a conflict. */
export async function saveCoupon(actor: Actor, id: string | null, raw: CouponFormValues, updatedAt?: string): Promise<CouponSaveResult> {
  const parsed = couponFormSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: 'Please fix the highlighted fields.', errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const categoryIds = [...new Set(v.categoryIds)];
  const productIds = [...new Set(v.productIds)];
  const data = {
    code: v.code,
    description: v.description,
    type: v.type,
    value: v.value,
    maxDiscount: v.maxDiscount,
    minOrderTotal: v.minOrder,
    startsAt: v.startsAt,
    endsAt: v.endsAt,
    usageLimit: v.usageLimit,
    perUserLimit: v.perUserLimit,
    firstOrderOnly: v.firstOrderOnly,
    excludeDiscounted: v.excludeDiscounted,
    isActive: v.isActive,
  };
  try {
    return await db.$transaction(async (tx): Promise<CouponSaveResult> => {
      const scopeProblem = await checkScopes(tx, categoryIds, productIds);
      if (scopeProblem) return { ok: false, message: 'Please fix the highlighted fields.', errors: scopeProblem };
      if (!id) {
        const c = await tx.coupon.create({
          data: { ...data, categories: { create: categoryIds.map((categoryId) => ({ categoryId })) }, products: { create: productIds.map((productId) => ({ productId })) } },
          include: { categories: true, products: true },
        });
        await logAudit({ actor, action: 'coupon.create', entity: 'Coupon', entityId: c.id, after: snapshot(c), tx });
        return { ok: true, id: c.id, message: `Coupon ${c.code} created.` };
      }
      const before = await tx.coupon.findUnique({ where: { id }, include: { categories: true, products: true } });
      if (!before || before.archivedAt) return { ok: false, message: 'This coupon no longer exists.' };
      if (updatedAt && before.updatedAt.toISOString() !== updatedAt) {
        return { ok: false, conflict: true, message: 'Someone else changed this coupon while you were editing. Reload to see their changes.' };
      }
      await tx.couponCategory.deleteMany({ where: { couponId: id } });
      await tx.couponProduct.deleteMany({ where: { couponId: id } });
      const after = await tx.coupon.update({
        where: { id },
        data: { ...data, categories: { create: categoryIds.map((categoryId) => ({ categoryId })) }, products: { create: productIds.map((productId) => ({ productId })) } },
        include: { categories: true, products: true },
      });
      await logAudit({ actor, action: 'coupon.update', entity: 'Coupon', entityId: id, before: snapshot(before), after: snapshot(after), tx });
      return { ok: true, id, message: `Coupon ${after.code} saved.` };
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return { ok: false, message: 'Please fix the highlighted fields.', errors: { code: 'Another coupon already uses this code.' } };
    }
    throw e;
  }
}

/** Pause or resume. */
export async function setCouponActive(actor: Actor, id: string, active: boolean): Promise<{ ok: boolean; message: string }> {
  return db.$transaction(async (tx) => {
    const c = await tx.coupon.findUnique({ where: { id }, select: { code: true, isActive: true, archivedAt: true } });
    if (!c || c.archivedAt) return { ok: false, message: 'Coupon not found.' };
    if (c.isActive === active) return { ok: true, message: 'Nothing changed.' };
    await tx.coupon.update({ where: { id }, data: { isActive: active } });
    await logAudit({ actor, action: active ? 'coupon.resume' : 'coupon.pause', entity: 'Coupon', entityId: id, before: { isActive: c.isActive }, after: { isActive: active }, tx });
    return { ok: true, message: active ? `${c.code} is active again.` : `${c.code} is paused. Bags using it lose the discount at their next check.` };
  });
}

/** Deletes a coupon nobody has used; one that any order used is archived instead (kept for the records). */
export async function deleteCoupon(actor: Actor, id: string): Promise<{ ok: boolean; message: string; archived?: boolean }> {
  return db.$transaction(async (tx) => {
    const c = await tx.coupon.findUnique({ where: { id }, include: { categories: true, products: true, _count: { select: { orders: true, redemptions: true } } } });
    if (!c || c.archivedAt) return { ok: false, message: 'Coupon not found.' };
    await tx.cart.updateMany({ where: { couponId: id }, data: { couponId: null } });
    if (c._count.orders || c._count.redemptions) {
      await tx.coupon.update({ where: { id }, data: { archivedAt: new Date(), isActive: false } });
      await logAudit({ actor, action: 'coupon.archive', entity: 'Coupon', entityId: id, before: snapshot(c), after: { archivedAt: true }, tx });
      return { ok: true, archived: true, message: `${c.code} has been used, so it was archived instead of deleted. Its orders keep their discount.` };
    }
    await tx.coupon.delete({ where: { id } });
    await logAudit({ actor, action: 'coupon.delete', entity: 'Coupon', entityId: id, before: snapshot(c), tx });
    return { ok: true, message: `${c.code} deleted.` };
  });
}

// ───────── Reading ─────────

export type CouponState = 'active' | 'scheduled' | 'expired' | 'paused' | 'used up' | 'archived';

export const COUPON_LIST_LIMIT = 500;

export async function listCoupons(opts: { showArchived: boolean }, now = new Date()) {
  const coupons = await db.coupon.findMany({
    where: opts.showArchived ? {} : { archivedAt: null },
    orderBy: [{ archivedAt: 'asc' }, { createdAt: 'desc' }],
    include: { _count: { select: { redemptions: true, categories: true, products: true } } },
    // Newest 500 (archived last): enough for any real store; keeps the page bounded.
    take: COUPON_LIST_LIMIT,
  });
  const held =await db.order.groupBy({ by: ['couponId'], where: { couponId: { in: coupons.map((c) => c.id) }, status: 'PENDING', expiresAt: { gt: now } }, _count: { _all: true } });
  const heldBy = new Map(held.map((h) => [h.couponId, h._count._all]));
  return coupons.map((c) => {
    const reserved = heldBy.get(c.id) ?? 0;
    const used = c._count.redemptions;
    const state: CouponState = c.archivedAt
      ? 'archived'
      : !c.isActive
        ? 'paused'
        : c.endsAt && c.endsAt <= now
          ? 'expired'
          : c.startsAt && c.startsAt > now
            ? 'scheduled'
            : c.usageLimit !== null && used + reserved >= c.usageLimit
              ? 'used up'
              : 'active';
    return { ...c, used, reserved, state };
  });
}

export async function getCouponForm(id: string) {
  const c = await db.coupon.findUnique({ where: { id }, include: { categories: true, products: true, _count: { select: { redemptions: true, orders: true } } } });
  if (!c) return null;
  const values: CouponFormValues = {
    code: c.code,
    description: c.description ?? '',
    type: c.type,
    value: c.type === 'PERCENT' ? String(c.value / 100) : paiseToRupeesInput(c.value),
    maxDiscount: paiseToRupeesInput(c.maxDiscount),
    minOrder: c.minOrderTotal ? paiseToRupeesInput(c.minOrderTotal) : '',
    startsAt: toIstInput(c.startsAt),
    endsAt: toIstInput(c.endsAt),
    usageLimit: c.usageLimit === null ? '' : String(c.usageLimit),
    perUserLimit: c.perUserLimit === null ? '' : String(c.perUserLimit),
    firstOrderOnly: c.firstOrderOnly,
    excludeDiscounted: c.excludeDiscounted,
    isActive: c.isActive,
    categoryIds: c.categories.map((x) => x.categoryId),
    productIds: c.products.map((x) => x.productId),
  };
  return { coupon: c, values };
}

export const EMPTY_COUPON_FORM: CouponFormValues = {
  code: '',
  description: '',
  type: 'PERCENT',
  value: '',
  maxDiscount: '',
  minOrder: '',
  startsAt: '',
  endsAt: '',
  usageLimit: '',
  perUserLimit: '',
  firstOrderOnly: false,
  excludeDiscounted: false,
  isActive: true,
  categoryIds: [],
  productIds: [],
};
