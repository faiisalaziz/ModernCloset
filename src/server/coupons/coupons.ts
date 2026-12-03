// Coupon checks, one place for bag, checkout quote and order creation. Every rule runs on the server
// every time; the browser only ever sends a code.
//
// Usage counting (limits stay accurate without a separate reservation table):
//   used = CouponRedemption rows (paid orders)
//        + PENDING orders with this coupon that haven't expired (they hold a reservation).
// An order that expires, is cancelled or replaced stops being PENDING, so its use is released automatically.
// Order creation locks the coupon row (lockCoupon) before counting, so two shoppers racing for the last
// use are handled one after the other: the second sees the first one's order.

import type { Prisma } from '@/generated/prisma/client';
import { applyCoupon, type CouponResult, type DiscountLine } from '@/lib/coupons/math';
import { db } from '@/lib/db';
import { formatINR } from '@/lib/money';

type Client = Prisma.TransactionClient | typeof db;

export const COUPON_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,19}$/;

/** "  save10 " → "SAVE10"; null when it can't be a code. */
export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return COUPON_CODE_PATTERN.test(code) ? code : null;
}

export type CouponErrorCode = 'NOT_FOUND' | 'PAUSED' | 'NOT_STARTED' | 'EXPIRED' | 'MIN_ORDER' | 'NOT_APPLICABLE' | 'USED_UP' | 'PER_USER' | 'FIRST_ORDER' | 'NEEDS_EMAIL';

export type CouponCheck =
  | { ok: true; couponId: string; code: string; result: CouponResult; note: string | null }
  | { ok: false; code: CouponErrorCode; message: string };

export type CouponIdentity = { userId: string | null; email: string | null };

export type CouponItem = { variantId: string; quantity: number };

const couponSelect = {
  id: true,
  code: true,
  type: true,
  value: true,
  minOrderTotal: true,
  maxDiscount: true,
  startsAt: true,
  endsAt: true,
  usageLimit: true,
  perUserLimit: true,
  isActive: true,
  firstOrderOnly: true,
  excludeDiscounted: true,
  archivedAt: true,
  categories: { select: { categoryId: true } },
  products: { select: { productId: true } },
} satisfies Prisma.CouponSelect;
type CouponRow = Prisma.CouponGetPayload<{ select: typeof couponSelect }>;

const day = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

/** The given categories plus every subcategory below them. */
export async function withSubcategories(client: Client, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const all = await client.category.findMany({ select: { id: true, parentId: true } });
  const children = new Map<string, string[]>();
  for (const c of all) if (c.parentId) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c.id]);
  const out = new Set<string>();
  const stack = [...ids];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    stack.push(...(children.get(id) ?? []));
  }
  return [...out];
}

/** Lines for the discount maths, with live prices from the database (never from the browser). */
export async function discountLinesFor(client: Client, items: CouponItem[]): Promise<DiscountLine[]> {
  const variants = await client.productVariant.findMany({
    where: { id: { in: items.map((i) => i.variantId) } },
    select: { id: true, price: true, mrp: true, productId: true, product: { select: { categoryId: true } } },
  });
  const byId = new Map(variants.map((v) => [v.id, v]));
  return items.flatMap((i) => {
    const v = byId.get(i.variantId);
    return v ? [{ variantId: v.id, productId: v.productId, categoryId: v.product.categoryId, lineTotal: v.price * i.quantity, onSale: v.price < v.mrp }] : [];
  });
}

/** Locks the coupon row until the end of the transaction (order creation). */
export async function lockCoupon(tx: Prisma.TransactionClient, couponId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Coupon" WHERE "id" = ${couponId} FOR UPDATE`;
}

/** Uses that count against the total limit (see the header). `excludeCartId`: this bag's own unpaid orders. */
export async function usesSoFar(client: Client, couponId: string, now: Date, excludeCartId?: string | null) {
  const [redeemed, held] = await Promise.all([
    client.couponRedemption.count({ where: { couponId } }),
    client.order.count({ where: { couponId, status: 'PENDING', expiresAt: { gt: now }, ...(excludeCartId ? { NOT: { sourceCartId: excludeCartId } } : {}) } }),
  ]);
  return redeemed + held;
}

function identityWhere(id: CouponIdentity): Prisma.OrderWhereInput[] {
  const or: Prisma.OrderWhereInput[] = [];
  if (id.userId) or.push({ userId: id.userId });
  if (id.email) or.push({ email: id.email.toLowerCase() });
  return or;
}

/** This customer's uses (by account or email): paid + still-held orders. */
export async function usesByCustomer(client: Client, couponId: string, id: CouponIdentity, now: Date, excludeCartId?: string | null) {
  const or = identityWhere(id);
  if (!or.length) return 0;
  const [redeemed, held] = await Promise.all([
    client.couponRedemption.count({
      where: { couponId, OR: [...(id.userId ? [{ userId: id.userId }] : []), ...(id.email ? [{ email: id.email.toLowerCase() }] : [])] },
    }),
    client.order.count({ where: { couponId, status: 'PENDING', expiresAt: { gt: now }, OR: or, ...(excludeCartId ? { NOT: { sourceCartId: excludeCartId } } : {}) } }),
  ]);
  return redeemed + held;
}

export async function hasPaidOrder(client: Client, id: CouponIdentity) {
  const or = identityWhere(id);
  if (!or.length) return false;
  return (await client.order.count({ where: { paidAt: { not: null }, OR: or } })) > 0;
}

/**
 * Checks a coupon against a bag and works out the discount.
 * stage 'bag': a guest without an email yet passes per-customer checks with a note (checked at checkout).
 * stage 'checkout': everything must pass.
 */
export async function checkCoupon(
  client: Client,
  ref: { code: string } | { id: string },
  input: { items: CouponItem[]; identity: CouponIdentity; now: Date; stage: 'bag' | 'checkout'; cartId?: string | null },
): Promise<CouponCheck> {
  const coupon: CouponRow | null =
    'code' in ref ? await client.coupon.findUnique({ where: { code: ref.code }, select: couponSelect }) : await client.coupon.findUnique({ where: { id: ref.id }, select: couponSelect });
  if (!coupon || coupon.archivedAt) return { ok: false, code: 'NOT_FOUND', message: 'We don’t recognise that coupon code.' };
  if (!coupon.isActive) return { ok: false, code: 'PAUSED', message: `Coupon ${coupon.code} isn’t active right now.` };
  if (coupon.startsAt && coupon.startsAt > input.now) return { ok: false, code: 'NOT_STARTED', message: `Coupon ${coupon.code} starts on ${day.format(coupon.startsAt)}.` };
  if (coupon.endsAt && coupon.endsAt <= input.now) return { ok: false, code: 'EXPIRED', message: `Coupon ${coupon.code} expired on ${day.format(coupon.endsAt)}.` };

  const lines = await discountLinesFor(client, input.items);
  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  if (subtotal < coupon.minOrderTotal) {
    return { ok: false, code: 'MIN_ORDER', message: `Add ${formatINR(coupon.minOrderTotal - subtotal)} more to use ${coupon.code} (minimum order ${formatINR(coupon.minOrderTotal)}).` };
  }

  const result = applyCoupon(lines, {
    type: coupon.type,
    value: coupon.value,
    maxDiscount: coupon.maxDiscount,
    excludeDiscounted: coupon.excludeDiscounted,
    categoryIds: await withSubcategories(client, coupon.categories.map((c) => c.categoryId)),
    productIds: coupon.products.map((p) => p.productId),
  });
  if (result.discount <= 0) {
    const allOnSale = coupon.excludeDiscounted && lines.length > 0 && lines.every((l) => l.onSale);
    return { ok: false, code: 'NOT_APPLICABLE', message: allOnSale ? `${coupon.code} doesn’t apply to items that are already on sale.` : `${coupon.code} doesn’t apply to the items in your bag.` };
  }

  if (coupon.usageLimit !== null && (await usesSoFar(client, coupon.id, input.now, input.cartId)) >= coupon.usageLimit) {
    return { ok: false, code: 'USED_UP', message: `Coupon ${coupon.code} has been fully used.` };
  }

  let note: string | null = null;
  const knowsCustomer = !!(input.identity.userId || input.identity.email);
  if (coupon.perUserLimit !== null || coupon.firstOrderOnly) {
    if (!knowsCustomer) {
      if (input.stage === 'checkout') return { ok: false, code: 'NEEDS_EMAIL', message: `Enter your email to use ${coupon.code}.` };
      note = 'We’ll confirm this coupon at checkout once we have your email.';
    } else {
      if (coupon.firstOrderOnly && (await hasPaidOrder(client, input.identity))) {
        return { ok: false, code: 'FIRST_ORDER', message: `${coupon.code} is only for your first order.` };
      }
      if (coupon.perUserLimit !== null && (await usesByCustomer(client, coupon.id, input.identity, input.now, input.cartId)) >= coupon.perUserLimit) {
        return { ok: false, code: 'PER_USER', message: coupon.perUserLimit === 1 ? `You’ve already used ${coupon.code}.` : `You’ve already used ${coupon.code} ${coupon.perUserLimit} times.` };
      }
    }
  }
  return { ok: true, couponId: coupon.id, code: coupon.code, result, note };
}
