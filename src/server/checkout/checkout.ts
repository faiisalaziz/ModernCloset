// Checkout: the quote shown on /checkout and the safe creation of a PENDING order.
// Prices, shipping, GST and totals are always worked out here from the database. The browser
// sends only contact details, an address, an idempotency key and the fingerprint of what it showed.

import { createHash } from 'node:crypto';
import { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { freeUnits } from '@/lib/catalog/availability';
import { addressSchema, contactSchema, createOrderSchema, quoteSchema, type Address } from '@/lib/checkout/validation';
import type { CheckoutError, CheckoutQuote, CreateOrderResponse, QuoteResponse } from '@/lib/checkout/types';
import { findState } from '@/lib/india';
import { deliveryWindow } from '@/lib/shipping/delivery';
import { getSettings, type Settings } from '@/server/settings';
import { getCart, ownerCartId, type CartOwner, type CookieChange } from '@/server/cart/cart';
import { isPurchasable } from '@/server/cart/view';
import { loadShopCategories } from '@/server/shop/visibility';
import { nextOrderNumber } from '@/server/orders/number';
import { releaseExpiredFor, releasePendingOrder } from '@/server/orders/release';
import { guestOrderToken, hashToken } from '@/server/orders/access';
import { pricingFingerprint, priceOrder, type OrderPricing, type PricingRules } from './pricing';
import { checkDeliverable } from '@/server/shipping/deliverable';
import { checkCoupon, lockCoupon, type CouponIdentity } from '@/server/coupons/coupons';

export type CheckoutUser = { id: string; email: string; emailVerified: Date | null; phone: string | null } | null;

export type CheckoutContext = {
  owner: CartOwner;
  user: CheckoutUser;
  /** The session belongs to a blocked account (a deleted or signed-out session just checks out as a guest). */
  blockedSession: boolean;
};

type Fail = CheckoutError & { status: number };

const fail = (status: number, code: CheckoutError['code'], error: string, extra: Partial<CheckoutError> = {}): Fail => ({ ok: false, status, code, error, ...extra });

// ───────── Shared pieces ─────────

function pricingRules(s: Settings): PricingRules {
  return {
    slabs: s['gst.slabs'],
    defaultRateBps: s['gst.defaultRateBps'],
    pricesIncludeGst: s['gst.pricesIncludeGst'],
    shippingTaxable: s['gst.shippingTaxable'],
    businessState: s['business.state'],
    flatShippingFee: s['shipping.flatFeePaise'],
    freeShippingFrom: s['shipping.freeAbovePaise'],
  };
}

/** The pincode must be one we deliver to, and match the chosen state. */
async function resolveDelivery(pincode: string, state: string | undefined) {
  const d = await checkDeliverable(pincode, state);
  if (!d.ok) return fail(422, d.code, d.message, { fields: { [d.field]: d.fieldMessage } });
  return { city: d.city, state: d.state, shippingCharge: d.shippingCharge };
}

const variantSelect = {
  id: true,
  sku: true,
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
      status: true,
      launchAt: true,
      categoryId: true,
      gstRateOverride: true,
      hsnCode: true,
      images: { orderBy: { position: 'asc' }, take: 6, select: { url: true, colorId: true } },
    },
  },
} satisfies Prisma.ProductVariantSelect;

type VariantRow = Prisma.ProductVariantGetPayload<{ select: typeof variantSelect }>;

const imageOf = (v: VariantRow) => (v.product.images.find((i) => i.colorId === v.colorId) ?? v.product.images.find((i) => i.colorId === null) ?? v.product.images[0])?.url ?? null;

type AppliedCoupon = { couponId: string; code: string; discount: number; note: string | null };
type Priced = { pricing: OrderPricing; coupon: AppliedCoupon | null; couponNotice: string | null; couponFailed: string | null };

/**
 * Prices the bag with its coupon (if any). The coupon is checked again here, every time.
 * `stage: 'checkout'` requires every rule to pass (order creation); a quote without the shopper's
 * email yet uses 'bag' (per-customer rules are confirmed when the order is placed).
 */
async function priceBag(
  client: Prisma.TransactionClient | typeof db,
  args: { cartId: string; items: { variantId: string; quantity: number }[]; variants: Map<string, VariantRow>; deliveryState: string; shippingCharge: number | null; settings: Settings; identity: CouponIdentity; now: Date; stage: 'bag' | 'checkout' },
): Promise<Priced> {
  const cart = await client.cart.findUnique({ where: { id: args.cartId }, select: { couponId: true } });
  let coupon: AppliedCoupon | null = null;
  let couponFailed: string | null = null;
  let lineDiscounts = new Map<string, number>();
  if (cart?.couponId) {
    const check = await checkCoupon(client, { id: cart.couponId }, { items: args.items, identity: args.identity, now: args.now, stage: args.stage, cartId: args.cartId });
    if (check.ok) {
      coupon = { couponId: check.couponId, code: check.code, discount: check.result.discount, note: check.note };
      lineDiscounts = check.result.lineDiscounts;
    } else couponFailed = check.message;
  }
  const pricing = priceOrder(
    args.items.map((i) => {
      const v = args.variants.get(i.variantId)!;
      return { variantId: v.id, quantity: i.quantity, unitPrice: v.price, gstRateOverride: v.product.gstRateOverride, discount: lineDiscounts.get(v.id) ?? 0 };
    }),
    args.deliveryState,
    args.shippingCharge,
    pricingRules(args.settings),
  );
  return { pricing, coupon, couponNotice: couponFailed ? `We removed your coupon: ${couponFailed}` : null, couponFailed };
}

function toQuote(pricing: OrderPricing, variants: Map<string, VariantRow>, settings: Settings, delivery: { city: string; state: string }, now: Date, coupon: Pick<Priced, 'coupon' | 'couponNotice'> = { coupon: null, couponNotice: null }): CheckoutQuote {
  const win = deliveryWindow(now, settings['shipping.deliveryDaysMin'], settings['shipping.deliveryDaysMax']);
  return {
    lines: pricing.lines.map((l) => {
      const v = variants.get(l.variantId)!;
      return { variantId: l.variantId, productName: v.product.name, size: v.size, color: v.color.name, image: imageOf(v), quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.lineTotal, discount: l.discount, gstRate: l.gstRate };
    }),
    subtotal: pricing.subtotal,
    discount: pricing.discount,
    shipping: pricing.shipping,
    taxableTotal: pricing.taxableTotal,
    cgst: pricing.cgst,
    sgst: pricing.sgst,
    igst: pricing.igst,
    taxTotal: pricing.taxTotal,
    grandTotal: pricing.grandTotal,
    pricesIncludeGst: settings['gst.pricesIncludeGst'],
    intraState: pricing.intraState,
    placeOfSupply: pricing.placeOfSupply,
    delivery: { city: delivery.city, state: delivery.state, ...win },
    coupon: coupon.coupon ? { code: coupon.coupon.code, discount: coupon.coupon.discount, note: coupon.coupon.note } : null,
    couponNotice: coupon.couponNotice,
    fingerprint: pricingFingerprint(pricing),
  };
}

/**
 * The bag must have items, and none that can't be bought (unavailable or sold out): those are
 * removed in the bag. Price changes and lowered quantities are confirmed on the checkout page
 * instead (the totals fingerprint no longer matches, so the shopper sees and confirms the change).
 */
async function checkedCart(owner: CartOwner) {
  const cart = await getCart(owner);
  if (!cart.ok) return { error: fail(500, 'CONFLICT', 'Couldn’t load your bag.'), cookie: cart.cookie };
  const owner2: CartOwner = owner.userId ? { userId: owner.userId, token: null } : owner;
  const cartId = await ownerCartId(owner2);
  if (!cartId || cart.cart.lines.length === 0) return { error: fail(400, 'EMPTY', 'Your bag is empty.'), cookie: cart.cookie };
  // Sold-out lines are decided inside the locked transaction (expired reservations are released first).
  if (cart.cart.lines.some((l) => l.status === 'unavailable')) {
    return { error: fail(409, 'CART_PROBLEM', 'Some items in your bag are no longer available. Please remove them first.', { cart: cart.cart }), cookie: cart.cookie };
  }
  return { cartId, view: cart.cart, cookie: cart.cookie };
}

// ───────── Quote ─────────

export async function quoteCheckout(ctx: CheckoutContext, raw: unknown): Promise<{ result: QuoteResponse & { status?: number }; cookie: CookieChange }> {
  const input = quoteSchema.safeParse(raw);
  if (!input.success) return { result: fail(400, 'INVALID', input.error.issues[0]!.message, { fields: { pincode: input.error.issues[0]!.message } }), cookie: {} };

  const settings = await getSettings();
  if (!findState(settings['business.state'])) return { result: fail(503, 'SETUP', 'Checkout is being set up. Please try again later.'), cookie: {} };

  const bag = await checkedCart(ctx.owner);
  if ('error' in bag) return { result: bag.error!, cookie: bag.cookie };

  const delivery = await resolveDelivery(input.data.pincode, input.data.state);
  if ('ok' in delivery) return { result: delivery, cookie: bag.cookie };

  const items = await db.cartItem.findMany({ where: { cartId: bag.cartId }, select: { quantity: true, variant: { select: variantSelect } } });
  const variants = new Map(items.map((i) => [i.variant.id, i.variant]));
  const now = new Date();
  const identity: CouponIdentity = { userId: ctx.user?.id ?? null, email: ctx.user?.email ?? null };
  const priced = await priceBag(db, {
    cartId: bag.cartId,
    items: items.map((i) => ({ variantId: i.variant.id, quantity: i.quantity })),
    variants,
    deliveryState: delivery.state,
    shippingCharge: delivery.shippingCharge,
    settings,
    identity,
    now,
    stage: ctx.user ? 'checkout' : 'bag',
  });
  // A coupon that no longer applies comes off the bag (the quote says why).
  if (priced.couponFailed) await db.cart.update({ where: { id: bag.cartId }, data: { couponId: null } });
  const notice = { coupon: priced.coupon, couponNotice: priced.couponNotice ?? bag.view.couponNotice };
  return { result: { ok: true, quote: toQuote(priced.pricing, variants, settings, delivery, now, notice) }, cookie: bag.cookie };
}

// ───────── Create order ─────────

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export type CreateOrderResult = { response: CreateOrderResponse & { status?: number }; cookie: CookieChange; guestToken?: string };

class Abort extends Error {
  constructor(public result: Fail) {
    super(result.error);
  }
}

/** The coupon stopped applying: the bag's coupon is removed (after the rollback) and the shopper is told why. */
class CouponAbort extends Error {}

export async function createOrder(ctx: CheckoutContext, raw: unknown, now = new Date()): Promise<CreateOrderResult> {
  // Field-by-field messages for the form (the union below only says "address is invalid").
  const r = (raw ?? {}) as { contact?: unknown; address?: unknown };
  const fieldErrors: Record<string, string> = {};
  const c = contactSchema.safeParse(r.contact);
  if (!c.success) for (const i of c.error.issues) fieldErrors[`contact.${String(i.path[0] ?? '')}`] ??= i.message;
  if (r.address && typeof r.address === 'object' && !('savedAddressId' in r.address)) {
    const a = addressSchema.safeParse(r.address);
    if (!a.success) for (const i of a.error.issues) fieldErrors[`address.${String(i.path[0] ?? '')}`] ??= i.message;
  }
  if (Object.keys(fieldErrors).length) return { response: fail(400, 'INVALID', 'Please check the highlighted fields.', { fields: fieldErrors }), cookie: {} };

  const input = createOrderSchema.safeParse(raw);
  if (!input.success) {
    const fields: Record<string, string> = {};
    for (const i of input.error.issues) fields[i.path.filter((p) => typeof p === 'string').join('.') || 'form'] ??= i.message;
    return { response: fail(400, 'INVALID', input.error.issues[0]!.message, { fields }), cookie: {} };
  }
  const body = input.data;

  // Who is ordering.
  if (ctx.blockedSession) return { response: fail(403, 'BLOCKED', 'This account can’t place orders. Please contact us.'), cookie: {} };
  if (ctx.user && !ctx.user.emailVerified) return { response: fail(403, 'VERIFY_EMAIL', 'Please verify your email address before placing an order.'), cookie: {} };
  const email = ctx.user?.email ?? body.contact.email;
  const blocked = await db.user.findFirst({ where: { email: body.contact.email, isBlocked: true }, select: { id: true } });
  if (blocked) return { response: fail(403, 'BLOCKED', 'This email address can’t place orders. Please contact us.'), cookie: {} };

  // Same checkout attempt again (double click, refresh, retry): return the order it made.
  const again = await db.order.findUnique({ where: { idempotencyKey: body.idempotencyKey }, select: { id: true, orderNumber: true, userId: true, sourceCartId: true } });
  if (again) return sameAttempt(ctx, again);

  const settings = await getSettings();
  if (!findState(settings['business.state'])) return { response: fail(503, 'SETUP', 'Checkout is being set up. Please try again later.'), cookie: {} };

  // Address: a saved one must belong to this user.
  let address: Address;
  if ('savedAddressId' in body.address) {
    if (!ctx.user) return { response: fail(400, 'INVALID', 'Please enter your address.'), cookie: {} };
    const saved = await db.address.findFirst({ where: { id: body.address.savedAddressId, userId: ctx.user.id } });
    if (!saved) return { response: fail(400, 'INVALID', 'That saved address no longer exists.'), cookie: {} };
    address = { fullName: saved.fullName, phone: saved.phone, line1: saved.line1, line2: saved.line2, landmark: saved.landmark, city: saved.city, state: (findState(saved.state)?.name ?? saved.state) as Address['state'], pincode: saved.pincode };
  } else {
    address = body.address;
  }
  const delivery = await resolveDelivery(address.pincode, address.state);
  if ('ok' in delivery) return { response: delivery, cookie: {} };

  const bag = await checkedCart(ctx.owner);
  if ('error' in bag) return { response: bag.error!, cookie: bag.cookie };
  const cartId = bag.cartId;
  // Loading the bag just took off a coupon that stopped applying: say so rather than "total changed".
  if (bag.view.couponNotice) return { response: fail(409, 'COUPON', `${bag.view.couponNotice} Please check your new total.`), cookie: bag.cookie };
  const contactHash = sha256(JSON.stringify([email, body.contact.phone, address]));
  const categories = new Set((await loadShopCategories()).map((c) => c.id));

  try {
    const result = await db.$transaction(
      async (tx) => {
        // One checkout per bag at a time: a second request waits here, then sees the first one's order.
        await tx.$queryRaw`SELECT "id" FROM "Cart" WHERE "id" = ${cartId} FOR UPDATE`;
        const items = await tx.cartItem.findMany({ where: { cartId }, select: { variantId: true, quantity: true }, orderBy: { variantId: 'asc' } });
        if (items.length === 0) throw new Abort(fail(400, 'EMPTY', 'Your bag is empty.'));
        const ids = items.map((i) => i.variantId);

        // Lock the stock rows (in id order, so two checkouts never deadlock), then read them fresh.
        await tx.$queryRaw`SELECT "id" FROM "ProductVariant" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
        await releaseExpiredFor(tx, ids, now);
        const variants = new Map((await tx.productVariant.findMany({ where: { id: { in: ids } }, select: variantSelect })).map((v) => [v.id, v]));

        // The coupon row is locked last (after the bag and the stock rows), so two shoppers racing for its
        // last use are handled one after the other, and the lock order never creates a deadlock.
        const bagCoupon = await tx.cart.findUnique({ where: { id: cartId }, select: { couponId: true } });
        if (bagCoupon?.couponId) await lockCoupon(tx, bagCoupon.couponId);
        const priced = await priceBag(tx, {
          cartId,
          items,
          variants,
          deliveryState: delivery.state,
          shippingCharge: delivery.shippingCharge,
          settings,
          identity: { userId: ctx.user?.id ?? null, email },
          now,
          stage: 'checkout',
        });
        if (priced.couponFailed) throw new CouponAbort(priced.couponFailed);
        const { pricing, coupon } = priced;
        const fingerprint = pricingFingerprint(pricing);
        const orderFingerprint = sha256(`${fingerprint}:${contactHash}`);

        // Same bag, same details, still waiting for payment: reuse that order.
        const reusable = await tx.order.findFirst({
          where: { sourceCartId: cartId, status: 'PENDING', cartFingerprint: orderFingerprint, expiresAt: { gt: now } },
          select: { id: true, orderNumber: true },
        });
        if (reusable) return { orderNumber: reusable.orderNumber, orderId: reusable.id, reused: true };

        // The total changed since the page showed it: ask the shopper to confirm.
        if (fingerprint !== body.quoteFingerprint) {
          throw new Abort(fail(409, 'PRICE_CHANGED', 'Your total has changed since you opened checkout. Please check and confirm.', { quote: toQuote(pricing, variants, settings, delivery, now, priced) }));
        }

        // An older unpaid order from this bag (different items or address) gives its stock back first,
        // so the shopper's own reservation doesn't count against them.
        const older = await tx.order.findMany({ where: { sourceCartId: cartId, status: 'PENDING' }, select: { id: true } });
        for (const o of older) await releasePendingOrder(tx, o.id, 'Replaced by a newer checkout from the same bag.', 'REPLACED');
        if (older.length) {
          for (const v of await tx.productVariant.findMany({ where: { id: { in: ids } }, select: variantSelect })) variants.set(v.id, v);
        }

        // Every line must still be buyable, with enough free stock.
        const short: string[] = [];
        for (const i of items) {
          const v = variants.get(i.variantId)!;
          if (!isPurchasable(v, { now, visibleCategoryIds: categories })) short.push(`${v.product.name} is no longer available`);
          else if (freeUnits(v) < i.quantity) short.push(freeUnits(v) === 0 ? `${v.product.name} (${v.size}) just sold out` : `Only ${freeUnits(v)} of ${v.product.name} (${v.size}) left`);
        }
        if (short.length) throw new Abort(fail(409, 'OUT_OF_STOCK', `${short.join('. ')}. Please update your bag.`));

        // Reserve.
        for (const i of items) {
          await tx.$executeRaw`UPDATE "ProductVariant" SET "reservedStock" = "reservedStock" + ${i.quantity}, "updatedAt" = now() WHERE "id" = ${i.variantId}`;
        }

        const orderNumber = await nextOrderNumber(tx, now);
        const snapshot = { ...address, country: 'India' };
        const order = await tx.order.create({
          data: {
            orderNumber,
            userId: ctx.user?.id ?? null,
            email,
            phone: body.contact.phone,
            status: 'PENDING',
            placedAt: now, // app-written, so date filters compare like with like
            subtotal: pricing.subtotal,
            discountTotal: pricing.discount,
            couponId: coupon?.couponId ?? null,
            couponCode: coupon?.code ?? null,
            shippingTotal: pricing.shipping,
            taxTotal: pricing.taxTotal,
            grandTotal: pricing.grandTotal,
            taxableTotal: pricing.taxableTotal,
            cgstTotal: pricing.cgst,
            sgstTotal: pricing.sgst,
            igstTotal: pricing.igst,
            pricesIncludeGst: settings['gst.pricesIncludeGst'],
            placeOfSupply: pricing.placeOfSupply,
            shippingAddress: snapshot,
            billingAddress: snapshot,
            expiresAt: new Date(now.getTime() + settings['orders.expiryMinutes'] * 60_000),
            idempotencyKey: body.idempotencyKey,
            cartFingerprint: orderFingerprint,
            sourceCartId: cartId,
            items: {
              create: pricing.lines.map((l) => {
                const v = variants.get(l.variantId)!;
                return {
                  variantId: v.id,
                  productName: v.product.name,
                  sku: v.sku,
                  size: v.size,
                  colorName: v.color.name,
                  imageUrl: imageOf(v),
                  hsnCode: v.product.hsnCode,
                  mrp: v.mrp,
                  unitPrice: l.unitPrice,
                  quantity: l.quantity,
                  lineTotal: l.lineTotal,
                  discountAmount: l.discount,
                  gstRate: l.gstRate,
                  gstAmount: l.gstAmount,
                  taxableValue: l.taxableValue,
                  cgstAmount: l.cgst,
                  sgstAmount: l.sgst,
                  igstAmount: l.igst,
                };
              }),
            },
            statusHistory: { create: { fromStatus: null, toStatus: 'PENDING', changedById: ctx.user?.id ?? null, note: 'Order placed; awaiting payment.' } },
          },
          select: { id: true },
        });
        // Guests open the order with a secret link; only its hash is stored.
        if (!ctx.user) await tx.order.update({ where: { id: order.id }, data: { guestAccessHash: hashToken(guestOrderToken(order.id)) } });
        await tx.stockMovement.createMany({
          data: items.map((i) => ({ variantId: i.variantId, change: i.quantity, reason: 'RESERVE' as const, refType: 'Order', refId: order.id, createdById: ctx.user?.id ?? null })),
        });

        // The shopper has now seen and accepted these prices and quantities.
        await tx.$executeRaw`UPDATE "CartItem" ci SET "priceSeen" = v."price", "adjustedFrom" = NULL, "updatedAt" = now()
                             FROM "ProductVariant" v WHERE v."id" = ci."variantId" AND ci."cartId" = ${cartId}`;

        if (ctx.user && body.saveAddress && !('savedAddressId' in body.address)) {
          const hasDefault = await tx.address.count({ where: { userId: ctx.user.id, isDefault: true } });
          await tx.address.create({ data: { userId: ctx.user.id, ...address, isDefault: hasDefault === 0 } });
        }
        return { orderNumber, orderId: order.id, reused: false };
      },
      { timeout: 15_000 },
    );
    const guestToken = ctx.user ? undefined : guestOrderToken(result.orderId);
    return { response: { ok: true, orderNumber: result.orderNumber, url: orderUrl(result.orderNumber, guestToken), reused: result.reused }, cookie: bag.cookie, guestToken };
  } catch (e) {
    if (e instanceof Abort) return { response: e.result, cookie: bag.cookie };
    if (e instanceof CouponAbort) {
      await db.cart.update({ where: { id: cartId }, data: { couponId: null } });
      return { response: fail(409, 'COUPON', `We removed your coupon: ${e.message} Please check your new total.`), cookie: bag.cookie };
    }
    // Two requests with the same key at the same moment: the second hits the unique key.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const won = await db.order.findUnique({ where: { idempotencyKey: body.idempotencyKey }, select: { id: true, orderNumber: true, userId: true, sourceCartId: true } });
      if (won) return sameAttempt(ctx, won);
    }
    throw e;
  }
}

/** The same idempotency key came back. Only the same customer (or the same guest bag) gets the order. */
async function sameAttempt(ctx: CheckoutContext, o: { id: string; orderNumber: string; userId: string | null; sourceCartId: string | null }): Promise<CreateOrderResult> {
  const conflict: CreateOrderResult = { response: fail(409, 'CONFLICT', 'This checkout was already used. Please reload the page.'), cookie: {} };
  if (o.userId) {
    if (o.userId !== ctx.user?.id) return conflict;
    return { response: { ok: true, orderNumber: o.orderNumber, url: orderUrl(o.orderNumber), reused: true }, cookie: {} };
  }
  // Guest order: the request must come from the bag that made it. It gets the same link again.
  const cartId = ctx.owner.token ? await ownerCartId({ userId: null, token: ctx.owner.token }) : null;
  if (!cartId || cartId !== o.sourceCartId) return conflict;
  const guestToken = guestOrderToken(o.id);
  return { response: { ok: true, orderNumber: o.orderNumber, url: orderUrl(o.orderNumber, guestToken), reused: true }, cookie: {}, guestToken };
}

export function orderUrl(orderNumber: string, guestToken?: string): string {
  return guestToken ? `/order/${orderNumber}?t=${guestToken}` : `/order/${orderNumber}`;
}
