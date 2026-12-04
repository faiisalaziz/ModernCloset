// The cart: one per logged-in user, or one per guest cookie. Every function returns the cart as
// the server sees it (current prices, problems, totals). The browser only ever sends variant ids,
// line ids and quantities; prices and totals from the browser are never read.

import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { freeUnits } from '@/lib/catalog/availability';
import { EMPTY_CART, type CartView } from '@/lib/cart/types';
import { getSettings } from '@/server/settings';
import { loadShopCategories } from '@/server/shop/visibility';
import { checkCoupon, normalizeCode } from '@/server/coupons/coupons';
import { buildCartView, isPurchasable, maxAllowed, plannedAdjustments, withCoupon, type CartRow, type CartRules } from './view';
import { hashCartToken, newCartToken } from './cookie';

// ───────── Input (strict: unknown keys such as "price" or "total" are rejected) ─────────

const id = z.string().trim().min(1).max(40).regex(/^[a-z0-9]+$/i, { error: 'Invalid id.' });
const quantity = z
  .number({ error: 'Quantity must be a number.' })
  .int({ error: 'Quantity must be a whole number.' })
  .min(1, { error: 'Quantity must be at least 1.' })
  .max(99, { error: 'Quantity is too large.' });

export const addItemSchema = z.strictObject({ variantId: id, quantity: quantity.default(1) });
export const setQuantitySchema = z.strictObject({ quantity });
export const lineIdSchema = id;

// ───────── Who owns the cart ─────────

export type CartOwner = { userId: string | null; token: string | null };

/** What the route must do with the guest cookie after the call. */
export type CookieChange = { set?: string; clear?: true };

export type CartResult = { ok: true; cart: CartView; cookie: CookieChange } | { ok: false; status: number; error: string; cart?: CartView; cookie: CookieChange };

class CartError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}

const rowSelect = {
  id: true,
  quantity: true,
  priceSeen: true,
  adjustedFrom: true,
  variant: {
    select: {
      id: true,
      size: true,
      price: true,
      mrp: true,
      stock: true,
      reservedStock: true,
      isActive: true,
      colorId: true,
      color: { select: { name: true } },
      product: {
        select: {
          name: true,
          slug: true,
          status: true,
          launchAt: true,
          categoryId: true,
          images: { orderBy: { position: 'asc' }, take: 6, select: { url: true, alt: true, colorId: true } },
        },
      },
    },
  },
} satisfies Prisma.CartItemSelect;

async function loadRules(): Promise<CartRules> {
  const [settings, categories] = await Promise.all([getSettings(), loadShopCategories()]);
  return {
    now: new Date(),
    visibleCategoryIds: new Set(categories.map((c) => c.id)),
    maxQtyPerItem: settings['cart.maxQtyPerItem'],
    flatShippingFee: settings['shipping.flatFeePaise'],
    freeShippingFrom: settings['shipping.freeAbovePaise'],
    pricesIncludeGst: settings['gst.pricesIncludeGst'],
  };
}

type Tx = Prisma.TransactionClient;

async function findCartId(tx: Tx, owner: CartOwner): Promise<string | null> {
  if (owner.userId) return (await tx.cart.findUnique({ where: { userId: owner.userId }, select: { id: true } }))?.id ?? null;
  if (owner.token) return (await tx.cart.findUnique({ where: { sessionId: hashCartToken(owner.token) }, select: { id: true } }))?.id ?? null;
  return null;
}

/** Finds the owner's cart, creating it (and a new guest cookie when needed). */
async function ensureCart(tx: Tx, owner: CartOwner, cookie: CookieChange): Promise<string> {
  const existing = await findCartId(tx, owner);
  if (existing) return existing;
  if (owner.userId) {
    return (await tx.cart.upsert({ where: { userId: owner.userId }, create: { userId: owner.userId }, update: {}, select: { id: true } })).id;
  }
  // Guest without a (valid) cookie: start a new cart. A cleared or forged cookie simply gets a fresh one.
  const token = newCartToken();
  cookie.set = token;
  return (await tx.cart.create({ data: { sessionId: hashCartToken(token) }, select: { id: true } })).id;
}

/**
 * Moves a guest cart into the user's cart after login: quantities are added up and capped at
 * free stock and the per-item limit. The guest cart is deleted afterwards.
 */
export async function mergeGuestCart(userId: string, token: string): Promise<void> {
  const rules = await loadRules();
  await db.$transaction(async (tx) => {
    const guest = await tx.cart.findUnique({ where: { sessionId: hashCartToken(token) }, select: { id: true, userId: true, couponId: true, items: { select: rowSelect } } });
    if (!guest || guest.userId) return;
    const mine = await tx.cart.findUnique({ where: { userId }, select: { id: true, couponId: true, items: { select: { id: true, variantId: true, quantity: true } } } });

    if (!mine) {
      // No cart yet: the guest cart simply becomes the user's.
      await tx.cart.update({ where: { id: guest.id }, data: { userId, sessionId: null } });
      return;
    }

    for (const g of guest.items) {
      const own = mine.items.find((i) => i.variantId === g.variant.id);
      const cap = isPurchasable(g.variant, rules) ? maxAllowed(g.variant, rules.maxQtyPerItem) : 0;
      if (own) {
        const next = Math.max(own.quantity, Math.min(own.quantity + g.quantity, cap));
        if (next !== own.quantity) await tx.cartItem.update({ where: { id: own.id }, data: { quantity: next } });
      } else {
        const next = Math.min(g.quantity, cap);
        // Unbuyable lines are kept as they are so the shopper sees what happened to them.
        const qty = cap === 0 ? g.quantity : next;
        await tx.cartItem.create({ data: { cartId: mine.id, variantId: g.variant.id, quantity: qty, priceSeen: g.priceSeen, adjustedFrom: g.adjustedFrom } });
      }
    }
    await tx.cart.delete({ where: { id: guest.id } });
    // A coupon applied as a guest carries over (checked again for this account on the next view).
    await tx.cart.update({ where: { id: mine.id }, data: { updatedAt: new Date(), ...(guest.couponId && !mine.couponId ? { couponId: guest.couponId } : {}) } });
  });
}

/** Lowers quantities that stock can no longer cover, then builds the view. */
/**
 * Stock held by this bag's own unpaid order counts as available to this bag: the shopper going
 * back to their bag (or to checkout) mustn't see their own reservation as "sold out".
 */
async function withOwnReservations(cartId: string, rows: CartRow[], now: Date): Promise<CartRow[]> {
  const own = await db.orderItem.groupBy({
    by: ['variantId'],
    where: { order: { sourceCartId: cartId, status: 'PENDING', expiresAt: { gt: now } } },
    _sum: { quantity: true },
  });
  if (own.length === 0) return rows;
  const held = new Map(own.map((o) => [o.variantId, o._sum.quantity ?? 0]));
  return rows.map((r) => {
    const h = held.get(r.variant.id) ?? 0;
    return h ? { ...r, variant: { ...r.variant, reservedStock: Math.max(0, r.variant.reservedStock - h) } } : r;
  });
}

async function loadRows(cartId: string, rules: CartRules): Promise<CartRow[]> {
  const rows = (await db.cartItem.findMany({ where: { cartId }, select: rowSelect, orderBy: { createdAt: 'asc' } })) as CartRow[];
  return withOwnReservations(cartId, rows, rules.now);
}

async function viewOf(cartId: string | null, rules: CartRules): Promise<CartView> {
  if (!cartId) return { ...EMPTY_CART, ...rulesSummary(rules) };
  let rows = await loadRows(cartId, rules);

  const adjust = plannedAdjustments(rows, rules);
  if (adjust.length) {
    await db.$transaction(
      adjust.map((a) =>
        // Only if nobody changed the line meanwhile; keep the first "from" when it drops twice.
        db.$executeRaw`UPDATE "CartItem" SET "quantity" = ${a.to}, "adjustedFrom" = COALESCE("adjustedFrom", ${a.from}), "updatedAt" = now()
                       WHERE "id" = ${a.id} AND "quantity" = ${a.from}`,
      ),
    );
    rows = await loadRows(cartId, rules);
  }
  return couponView(cartId, buildCartView(rows, rules), rules);
}

/**
 * The bag's coupon, checked again against the current bag (prices, limits, dates). A coupon that no
 * longer applies is taken off the bag, with a one-time notice saying why.
 */
async function couponView(cartId: string, view: CartView, rules: CartRules): Promise<CartView> {
  const cart = await db.cart.findUnique({ where: { id: cartId }, select: { couponId: true, user: { select: { id: true, email: true } } } });
  if (!cart?.couponId) return view;
  const items = view.lines.filter((l) => l.status === 'ok').map((l) => ({ variantId: l.variantId, quantity: l.quantity }));
  const check = items.length
    ? await checkCoupon(db, { id: cart.couponId }, { items, identity: { userId: cart.user?.id ?? null, email: cart.user?.email ?? null }, now: rules.now, stage: 'bag', cartId })
    : null;
  if (check?.ok) return withCoupon(view, { code: check.code, discount: check.result.discount, note: check.note }, rules);
  if (!check) return view; // nothing buyable right now: keep the coupon for when there is
  await db.cart.updateMany({ where: { id: cartId, couponId: cart.couponId }, data: { couponId: null } });
  return { ...view, couponNotice: `We removed your coupon: ${check.message}` };
}

function rulesSummary(rules: CartRules): Partial<CartView> {
  return {
    flatShippingFee: rules.flatShippingFee,
    freeShippingFrom: rules.freeShippingFrom,
    pricesIncludeGst: rules.pricesIncludeGst,
    maxQtyPerItem: rules.maxQtyPerItem,
  };
}

/** Merges a leftover guest cart first, so every call below sees one cart. */
async function prepare(owner: CartOwner): Promise<{ owner: CartOwner; cookie: CookieChange }> {
  if (owner.userId && owner.token) {
    await mergeGuestCart(owner.userId, owner.token);
    return { owner: { userId: owner.userId, token: null }, cookie: { clear: true } };
  }
  return { owner, cookie: {} };
}

async function run(
  owner0: CartOwner,
  change: (tx: Tx, cartId: string, rules: CartRules) => Promise<void>,
  opts: { create: boolean; missingOk?: boolean },
): Promise<CartResult> {
  const { owner, cookie } = await prepare(owner0);
  const rules = await loadRules();
  // Removing from or clearing a bag that doesn't exist (cookies cleared, other tab) is simply done.
  if (opts.missingOk && !(await findCartId(db, owner))) return { ok: true, cart: await viewOf(null, rules), cookie };
  let cartId: string | null = null;
  try {
    await db.$transaction(async (tx) => {
      cartId = opts.create ? await ensureCart(tx, owner, cookie) : await findCartId(tx, owner);
      if (!cartId) throw new CartError('Your bag is empty.', 404);
      await change(tx, cartId, rules);
      await tx.cart.update({ where: { id: cartId }, data: { updatedAt: new Date() } });
    });
  } catch (e) {
    if (e instanceof CartError) {
      if (cookie.set) delete cookie.set; // the new cart was rolled back with the transaction
      const current = await findCartId(db, owner);
      return { ok: false, status: e.status, error: e.message, cart: await viewOf(current, rules), cookie };
    }
    throw e;
  }
  return { ok: true, cart: await viewOf(cartId, rules), cookie };
}

// ───────── Public API ─────────

export async function getCart(owner0: CartOwner): Promise<CartResult> {
  const { owner, cookie } = await prepare(owner0);
  const rules = await loadRules();
  const cartId = await findCartId(db, owner);
  if (owner.token && !owner.userId && !cartId) cookie.clear = true; // stale cookie (cart cleaned up)
  if (cartId) {
    // Keep active guest carts away from the 30-day cleanup (at most one write a day).
    await db.cart.updateMany({ where: { id: cartId, updatedAt: { lt: new Date(Date.now() - 86_400_000) } }, data: { updatedAt: new Date() } });
  }
  return { ok: true, cart: await viewOf(cartId, rules), cookie };
}

/**
 * The cart for a page render (/cart), so the bag shows without waiting for the browser to fetch it.
 * Same view and prices as getCart, but no cookie changes, no guest-cart merge and no keep-alive write:
 * when a merge is pending (logged in AND a guest cookie) it returns null and the browser's own
 * GET /api/cart does the merge as before.
 */
export async function peekCart(owner: CartOwner): Promise<CartView | null> {
  if (owner.userId && owner.token) return null;
  const rules = await loadRules();
  return viewOf(await findCartId(db, owner), rules);
}

export async function addItem(owner: CartOwner, raw: unknown): Promise<CartResult> {
  const input = addItemSchema.safeParse(raw);
  if (!input.success) return { ok: false, status: 400, error: input.error.issues[0]!.message, cookie: {} };
  const { variantId, quantity: qty } = input.data;

  return run(
    owner,
    async (tx, cartId, rules) => {
      const variant = await tx.productVariant.findUnique({
        where: { id: variantId },
        select: { id: true, price: true, stock: true, reservedStock: true, isActive: true, product: { select: { status: true, launchAt: true, categoryId: true } } },
      });
      if (!variant || !isPurchasable(variant, rules)) throw new CartError('This item isn’t available.', 404);
      const free = freeUnits(variant);
      if (free <= 0) throw new CartError('Sorry, this size just sold out.');
      const cap = maxAllowed(variant, rules.maxQtyPerItem);

      // Atomic: two quick clicks or two tabs can't both slip past the limit.
      const line = await tx.cartItem.upsert({
        where: { cartId_variantId: { cartId, variantId } },
        create: { cartId, variantId, quantity: qty, priceSeen: variant.price },
        update: { quantity: { increment: qty }, priceSeen: variant.price, adjustedFrom: null },
        select: { quantity: true },
      });
      if (line.quantity > cap) {
        const already = line.quantity - qty;
        throw new CartError(
          cap === rules.maxQtyPerItem && free > cap
            ? `You can buy up to ${cap} of this item${already ? ` and you already have ${already} in your bag` : ''}.`
            : `Only ${free} left${already ? `, and you already have ${already} in your bag` : ''}.`,
        );
      }
    },
    { create: true },
  );
}

export async function setQuantity(owner: CartOwner, lineId: unknown, raw: unknown): Promise<CartResult> {
  const idOk = lineIdSchema.safeParse(lineId);
  const input = setQuantitySchema.safeParse(raw);
  if (!idOk.success) return { ok: false, status: 400, error: 'Invalid item.', cookie: {} };
  if (!input.success) return { ok: false, status: 400, error: input.error.issues[0]!.message, cookie: {} };

  return run(
    owner,
    async (tx, cartId, rules) => {
      const line = await tx.cartItem.findFirst({ where: { id: idOk.data, cartId }, select: { id: true, variant: { select: rowSelect.variant.select } } });
      if (!line) throw new CartError('That item isn’t in your bag any more.', 404);
      if (!isPurchasable(line.variant, rules)) throw new CartError('This item is no longer available. Please remove it.');
      const free = freeUnits(line.variant);
      if (free <= 0) throw new CartError('This size sold out. Please remove it.');
      const cap = maxAllowed(line.variant, rules.maxQtyPerItem);
      if (input.data.quantity > cap) {
        throw new CartError(cap < rules.maxQtyPerItem || free <= cap ? `Only ${free} left.` : `You can buy up to ${cap} of this item.`);
      }
      // Changing the quantity counts as seeing the current price.
      await tx.cartItem.update({ where: { id: line.id }, data: { quantity: input.data.quantity, priceSeen: line.variant.price, adjustedFrom: null } });
    },
    { create: false },
  );
}

export async function removeItem(owner: CartOwner, lineId: unknown): Promise<CartResult> {
  const idOk = lineIdSchema.safeParse(lineId);
  if (!idOk.success) return { ok: false, status: 400, error: 'Invalid item.', cookie: {} };
  return run(
    owner,
    async (tx, cartId) => {
      // Already gone (another tab, double click) is fine: the result is the same.
      await tx.cartItem.deleteMany({ where: { id: idOk.data, cartId } });
    },
    { create: false, missingOk: true },
  );
}

export async function clearCart(owner: CartOwner): Promise<CartResult> {
  return run(owner, async (tx, cartId) => void (await tx.cartItem.deleteMany({ where: { cartId } })), { create: false, missingOk: true });
}

/** "Got it": the shopper has seen the new prices and lowered quantities. */
export async function acknowledgeChanges(owner: CartOwner): Promise<CartResult> {
  return run(
    owner,
    async (tx, cartId) => {
      await tx.$executeRaw`UPDATE "CartItem" ci SET "priceSeen" = v."price", "adjustedFrom" = NULL, "updatedAt" = now()
                           FROM "ProductVariant" v WHERE v."id" = ci."variantId" AND ci."cartId" = ${cartId}`;
    },
    { create: false, missingOk: true },
  );
}

const couponSchema = z.strictObject({ code: z.string().trim().min(1, { error: 'Enter a coupon code.' }).max(40) });

/** Applies a coupon to the bag after checking every rule. The bag is unchanged when it doesn't apply. */
export async function applyCouponCode(owner: CartOwner, raw: unknown): Promise<CartResult> {
  const input = couponSchema.safeParse(raw);
  if (!input.success) return { ok: false, status: 400, error: input.error.issues[0]!.message, cookie: {} };
  const code = normalizeCode(input.data.code);
  return run(
    owner,
    async (tx, cartId, rules) => {
      if (!code) throw new CartError('We don’t recognise that coupon code.', 422);
      const items = await tx.cartItem.findMany({ where: { cartId }, select: { variantId: true, quantity: true } });
      if (!items.length) throw new CartError('Add something to your bag first.', 422);
      const user = owner.userId ? await tx.user.findUnique({ where: { id: owner.userId }, select: { id: true, email: true } }) : null;
      const check = await checkCoupon(tx, { code }, { items, identity: { userId: user?.id ?? null, email: user?.email ?? null }, now: rules.now, stage: 'bag', cartId });
      if (!check.ok) throw new CartError(check.message, 422);
      await tx.cart.update({ where: { id: cartId }, data: { couponId: check.couponId } });
    },
    { create: false },
  );
}

export async function removeCoupon(owner: CartOwner): Promise<CartResult> {
  return run(
    owner,
    async (tx, cartId) => {
      await tx.cart.update({ where: { id: cartId }, data: { couponId: null } });
    },
    { create: false, missingOk: true },
  );
}

/** The owner's cart id after any guest-cart merge (for checkout). */
export async function ownerCartId(owner: CartOwner): Promise<string | null> {
  return findCartId(db, owner);
}
