// Builds the cart the shopper sees from database rows: current prices, line totals, problems,
// shipping and totals. Pure (no database), so the rules are easy to test.

import { LOW_STOCK_MAX, freeUnits } from '@/lib/catalog/availability';
import { formatINR } from '@/lib/money';
import type { CartLine, CartView } from '@/lib/cart/types';

export type CartRow = {
  id: string;
  quantity: number;
  priceSeen: number;
  adjustedFrom: number | null;
  variant: {
    id: string;
    size: string;
    price: number;
    mrp: number;
    stock: number;
    reservedStock: number;
    isActive: boolean;
    color: { name: string };
    product: {
      name: string;
      slug: string;
      status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
      launchAt: Date | null;
      categoryId: string;
      images: { url: string; alt: string | null; colorId: string | null }[];
    };
    colorId: string;
  };
};

export type CartRules = {
  now: Date;
  visibleCategoryIds: ReadonlySet<string>;
  maxQtyPerItem: number;
  flatShippingFee: number;
  freeShippingFrom: number | null;
  pricesIncludeGst: boolean;
};

/** Can this variant be bought at all right now? (Same visibility rule as the shop.) */
export function isPurchasable(
  v: { isActive: boolean; product: { status: string; launchAt: Date | null; categoryId: string } },
  rules: Pick<CartRules, 'now' | 'visibleCategoryIds'>,
): boolean {
  const p = v.product;
  return v.isActive && p.status === 'PUBLISHED' && (!p.launchAt || p.launchAt <= rules.now) && rules.visibleCategoryIds.has(p.categoryId);
}

/** Highest quantity allowed for a variant: free stock and the per-item limit. */
export function maxAllowed(v: Pick<CartRow['variant'], 'stock' | 'reservedStock'>, maxQtyPerItem: number): number {
  return Math.max(0, Math.min(freeUnits(v), maxQtyPerItem));
}

/**
 * Lines whose quantity must come down because stock fell (or the limit was lowered).
 * Lines that can't be bought at all are left alone: the shopper removes them.
 */
export function plannedAdjustments(rows: CartRow[], rules: CartRules): { id: string; from: number; to: number }[] {
  return rows.flatMap((r) => {
    if (!isPurchasable(r.variant, rules)) return [];
    const cap = maxAllowed(r.variant, rules.maxQtyPerItem);
    return cap > 0 && r.quantity > cap ? [{ id: r.id, from: r.quantity, to: cap }] : [];
  });
}

/** Shipping for a subtotal: free from the threshold, otherwise the flat fee (nothing for an empty cart). */
export function shippingFor(subtotal: number, flatFee: number, freeFrom: number | null): number {
  if (subtotal <= 0) return 0;
  if (freeFrom !== null && subtotal >= freeFrom) return 0;
  return flatFee;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Adds a checked coupon to a cart view: discount, and shipping/total on the discounted goods value
 * (free shipping is judged after the coupon; shipping itself is never discounted).
 */
export function withCoupon(view: CartView, coupon: { code: string; discount: number; note: string | null }, rules: Pick<CartRules, 'flatShippingFee' | 'freeShippingFrom'>): CartView {
  const goods = view.subtotal - coupon.discount;
  const shipping = view.subtotal <= 0 ? 0 : shippingFor(Math.max(goods, 1), rules.flatShippingFee, rules.freeShippingFrom);
  const amountToFreeShipping = rules.freeShippingFrom !== null && view.subtotal > 0 && goods < rules.freeShippingFrom ? rules.freeShippingFrom - goods : 0;
  return { ...view, coupon, discount: coupon.discount, shipping, amountToFreeShipping, total: goods + shipping };
}

export function buildCartView(rows: CartRow[], rules: CartRules): CartView {
  const lines: CartLine[] = rows.map((r) => {
    const v = r.variant;
    const free = freeUnits(v);
    const purchasable = isPurchasable(v, rules);
    const status = !purchasable ? 'unavailable' : free <= 0 ? 'soldOut' : 'ok';
    const ok = status === 'ok';
    const priceChange = ok && r.priceSeen !== v.price ? { from: r.priceSeen, to: v.price } : null;
    const adjustedFrom = ok && r.adjustedFrom !== null && r.adjustedFrom !== r.quantity ? r.adjustedFrom : null;
    const image = v.product.images.find((i) => i.colorId === v.colorId) ?? v.product.images.find((i) => i.colorId === null) ?? v.product.images[0];

    let message: string | null = null;
    if (status === 'unavailable') message = 'This item is no longer available. Please remove it.';
    else if (status === 'soldOut') message = 'This size just sold out. Please remove it.';
    else if (adjustedFrom !== null) message = `Only ${r.quantity} left, so we changed the quantity from ${adjustedFrom} to ${r.quantity}.`;
    if (ok && priceChange) {
      const change = `The price ${priceChange.to > priceChange.from ? 'went up' : 'dropped'} from ${formatINR(priceChange.from)} to ${formatINR(priceChange.to)}.`;
      message = message ? `${message} ${change}` : change;
    }

    return {
      id: r.id,
      variantId: v.id,
      productName: v.product.name,
      slug: v.product.slug,
      size: v.size,
      color: v.color.name,
      image: image ? { url: image.url, alt: image.alt ?? v.product.name } : null,
      unitPrice: v.price,
      mrp: v.mrp,
      quantity: r.quantity,
      lineTotal: ok ? v.price * r.quantity : 0,
      maxQuantity: ok ? maxAllowed(v, rules.maxQtyPerItem) : 0,
      lowStock: ok && free <= LOW_STOCK_MAX ? free : null,
      status,
      priceChange,
      adjustedFrom,
      message,
    };
  });

  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const shipping = shippingFor(subtotal, rules.flatShippingFee, rules.freeShippingFrom);
  const amountToFreeShipping = rules.freeShippingFrom !== null && subtotal > 0 && subtotal < rules.freeShippingFrom ? rules.freeShippingFrom - subtotal : 0;

  const gone = lines.filter((l) => l.status !== 'ok').length;
  const priced = lines.filter((l) => l.priceChange).length;
  const lowered = lines.filter((l) => l.adjustedFrom !== null).length;
  const problems = [
    gone ? `${plural(gone, 'item is', 'items are')} no longer available. Remove ${gone === 1 ? 'it' : 'them'} to continue.` : null,
    priced ? `${plural(priced, 'price has', 'prices have')} changed since you added ${priced === 1 ? 'it' : 'them'}.` : null,
    lowered ? `We lowered the quantity of ${plural(lowered, 'item', 'items')} because stock ran low.` : null,
  ].filter((x): x is string => x !== null);

  return {
    lines,
    itemCount: lines.reduce((n, l) => n + l.quantity, 0),
    subtotal,
    discount: 0,
    coupon: null,
    couponNotice: null,
    shipping,
    flatShippingFee: rules.flatShippingFee,
    freeShippingFrom: rules.freeShippingFrom,
    amountToFreeShipping,
    pricesIncludeGst: rules.pricesIncludeGst,
    total: subtotal + shipping,
    maxQtyPerItem: rules.maxQtyPerItem,
    canCheckout: lines.length > 0 && problems.length === 0,
    problems,
    needsAcknowledgement: priced > 0 || lowered > 0,
  };
}
