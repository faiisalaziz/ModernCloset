// Coupon arithmetic. Pure (no database), so every rule is unit-tested. All money in integer paise.
//
// 1. Eligible lines: in the coupon's categories (incl. subcategories) or products, or all lines when the
//    coupon has neither; with `excludeDiscounted`, lines already selling below MRP are left out.
// 2. Discount: PERCENT = floor(eligible total × bps / 10000), capped at maxDiscount;
//    FLAT = min(value, eligible total). Never more than the eligible total; shipping is never discounted.
// 3. Allocation across eligible lines (largest remainder method):
//    each line first gets floor(discount × line / eligible total); the paise left over go, one each, to the
//    lines with the largest dropped remainders (ties: larger line first, then variant id). The line
//    discounts therefore always add up EXACTLY to the discount, and no line goes below zero.

export type CouponType = 'PERCENT' | 'FLAT';

export type CouponRule = {
  type: CouponType;
  /** PERCENT: basis points (1000 = 10%); FLAT: paise. */
  value: number;
  maxDiscount: number | null;
  excludeDiscounted: boolean;
  /** Category ids it applies to, already expanded with their subcategories. Empty + no products = everything. */
  categoryIds: string[];
  productIds: string[];
};

export type DiscountLine = {
  variantId: string;
  productId: string;
  categoryId: string;
  /** unitPrice × quantity, before the coupon. */
  lineTotal: number;
  /** Selling below MRP already. */
  onSale: boolean;
};

export function isEligible(line: DiscountLine, rule: Pick<CouponRule, 'excludeDiscounted' | 'categoryIds' | 'productIds'>): boolean {
  if (rule.excludeDiscounted && line.onSale) return false;
  const scoped = rule.categoryIds.length > 0 || rule.productIds.length > 0;
  if (!scoped) return true;
  return rule.productIds.includes(line.productId) || rule.categoryIds.includes(line.categoryId);
}

/** The total discount for an eligible amount. */
export function couponDiscount(eligibleTotal: number, rule: Pick<CouponRule, 'type' | 'value' | 'maxDiscount'>): number {
  if (eligibleTotal <= 0) return 0;
  let d = rule.type === 'PERCENT' ? Math.floor((eligibleTotal * rule.value) / 10_000) : rule.value;
  if (rule.type === 'PERCENT' && rule.maxDiscount !== null) d = Math.min(d, rule.maxDiscount);
  return Math.max(0, Math.min(d, eligibleTotal));
}

/**
 * Splits `total` over the lines in proportion to their amounts (largest remainder method). The result
 * adds up exactly to `total` (which must not exceed the sum of the amounts).
 */
export function allocate(total: number, lines: { key: string; amount: number }[]): Map<string, number> {
  const out = new Map(lines.map((l) => [l.key, 0]));
  const sum = lines.reduce((s, l) => s + l.amount, 0);
  if (total <= 0 || sum <= 0) return out;
  if (total > sum) throw new Error('allocate: total is larger than the lines');
  const T = BigInt(total);
  const S = BigInt(sum);
  const parts = lines.map((l) => {
    const exact = T * BigInt(l.amount);
    return { ...l, base: Number(exact / S), rem: exact % S };
  });
  let left = total - parts.reduce((s, p) => s + p.base, 0);
  const order = [...parts].sort((a, b) => (a.rem === b.rem ? (b.amount - a.amount || a.key.localeCompare(b.key)) : a.rem > b.rem ? -1 : 1));
  for (const p of order) {
    if (left <= 0) break;
    if (p.base < p.amount) {
      p.base += 1;
      left -= 1;
    }
  }
  for (const p of parts) out.set(p.key, p.base);
  return out;
}

export type CouponResult = {
  eligibleTotal: number;
  discount: number;
  /** Per variant id; lines that aren't eligible get 0. */
  lineDiscounts: Map<string, number>;
};

export function applyCoupon(lines: DiscountLine[], rule: CouponRule): CouponResult {
  const eligible = lines.filter((l) => isEligible(l, rule));
  const eligibleTotal = eligible.reduce((s, l) => s + l.lineTotal, 0);
  const discount = couponDiscount(eligibleTotal, rule);
  const shares = allocate(
    discount,
    eligible.map((l) => ({ key: l.variantId, amount: l.lineTotal })),
  );
  const lineDiscounts = new Map(lines.map((l) => [l.variantId, shares.get(l.variantId) ?? 0]));
  return { eligibleTotal, discount, lineDiscounts };
}

/** Price per piece after a line's discount, rounded UP to the paisa (used to pick the GST slab). */
export function netUnitPrice(lineTotal: number, discount: number, quantity: number): number {
  return Math.ceil((lineTotal - discount) / quantity);
}
