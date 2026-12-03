// Prices an order from database values only: lines, shipping, GST (with its CGST/SGST/IGST split)
// and the grand total. Pure, so every rule is unit-tested. All money in integer paise.

import { createHash } from 'node:crypto';
import { findState } from '@/lib/india';
import { gstForLine, gstRateFor, splitGst, type GstSlab } from '@/server/tax/gst';

export type PricingLine = {
  variantId: string;
  quantity: number;
  /** Current price per unit from ProductVariant (never from the browser). */
  unitPrice: number;
  gstRateOverride: number | null;
};

export type PricingRules = {
  slabs: GstSlab[];
  defaultRateBps: number;
  pricesIncludeGst: boolean;
  /** GST on shipping at the highest item rate (a composite supply). Off by default. */
  shippingTaxable?: boolean;
  businessState: string;
  flatShippingFee: number;
  freeShippingFrom: number | null;
};

export type PricedLine = PricingLine & {
  lineTotal: number;
  gstRate: number;
  gstAmount: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
};

export type OrderPricing = {
  lines: PricedLine[];
  subtotal: number;
  discount: number;
  shipping: number;
  /** GST on the shipping fee (0 unless shippingTaxable), already counted in taxTotal and the splits. */
  shippingGst: { rate: number; amount: number; taxableValue: number; cgst: number; sgst: number; igst: number };
  taxableTotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  taxTotal: number;
  grandTotal: number;
  intraState: boolean;
  placeOfSupply: string;
};

/**
 * Shipping, in this order: the pincode's own charge (when it has one), then free at or above the
 * threshold, then the flat fee.
 */
export function shippingCharge(subtotal: number, pincodeCharge: number | null, rules: Pick<PricingRules, 'flatShippingFee' | 'freeShippingFrom'>): number {
  if (subtotal <= 0) return 0;
  if (pincodeCharge !== null) return pincodeCharge;
  if (rules.freeShippingFrom !== null && subtotal >= rules.freeShippingFrom) return 0;
  return rules.flatShippingFee;
}

/** Same state? Compares official names, so "Orissa" and "Odisha" match. */
export function sameState(a: string, b: string): boolean {
  const sa = findState(a);
  const sb = findState(b);
  return !!sa && !!sb && sa.code === sb.code;
}

export function priceOrder(lines: PricingLine[], shipState: string, pincodeCharge: number | null, rules: PricingRules): OrderPricing {
  const intraState = sameState(rules.businessState, shipState);
  const priced = lines.map((l): PricedLine => {
    // The rate depends on the price per piece (after discount; no discounts yet).
    let gstRate: number;
    try {
      gstRate = gstRateFor(l.unitPrice, { slabs: rules.slabs, pricesIncludeGst: rules.pricesIncludeGst }, l.gstRateOverride);
    } catch {
      gstRate = l.gstRateOverride ?? rules.defaultRateBps;
    }
    const lineTotal = l.unitPrice * l.quantity;
    const g = gstForLine(lineTotal, gstRate, rules.pricesIncludeGst);
    return { ...l, lineTotal, gstRate, gstAmount: g.gstAmount, taxableValue: g.taxableValue, ...splitGst(g.gstAmount, intraState) };
  });

  const sum = (f: (l: PricedLine) => number) => priced.reduce((s, l) => s + f(l), 0);
  const subtotal = sum((l) => l.lineTotal);
  const shipping = shippingCharge(subtotal, pincodeCharge, rules);
  const discount = 0; // coupons come later

  // Shipping GST (optional): the highest rate among the items, inclusive/exclusive like the items.
  let shippingGst = { rate: 0, amount: 0, taxableValue: shipping, cgst: 0, sgst: 0, igst: 0 };
  if (rules.shippingTaxable && shipping > 0 && priced.length) {
    const rate = Math.max(...priced.map((l) => l.gstRate));
    const g = gstForLine(shipping, rate, rules.pricesIncludeGst);
    shippingGst = { rate, amount: g.gstAmount, taxableValue: g.taxableValue, ...splitGst(g.gstAmount, intraState) };
  }
  const taxTotal = sum((l) => l.gstAmount) + shippingGst.amount;
  return {
    lines: priced,
    subtotal,
    discount,
    shipping,
    shippingGst,
    // Taxable value of the goods only; the shipping part is in shippingGst.
    taxableTotal: sum((l) => l.taxableValue),
    cgst: sum((l) => l.cgst) + shippingGst.cgst,
    sgst: sum((l) => l.sgst) + shippingGst.sgst,
    igst: sum((l) => l.igst) + shippingGst.igst,
    taxTotal,
    // Inclusive prices already contain the GST; exclusive prices have it added.
    grandTotal: subtotal - discount + shipping + (rules.pricesIncludeGst ? 0 : taxTotal),
    intraState,
    placeOfSupply: findState(shipState)?.name ?? shipState,
  };
}

/**
 * A short fingerprint of what the shopper was shown (lines, prices, shipping, tax, total).
 * The checkout page sends it back; if the server's fresh calculation differs, the shopper is
 * asked to confirm the new total. It is only compared, never used as a price.
 */
export function pricingFingerprint(p: OrderPricing): string {
  const data = {
    l: [...p.lines].sort((a, b) => a.variantId.localeCompare(b.variantId)).map((l) => [l.variantId, l.quantity, l.unitPrice, l.gstAmount]),
    s: p.shipping,
    t: p.taxTotal,
    g: p.grandTotal,
    i: p.intraState,
  };
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}
