import { describe, expect, it } from 'vitest';
import { allocate, applyCoupon, couponDiscount, isEligible, netUnitPrice, type CouponRule, type DiscountLine } from '../../src/lib/coupons/math';
import { normalizeCode } from '../../src/server/coupons/coupons';
import { priceOrder, pricingFingerprint, type PricingRules } from '../../src/server/checkout/pricing';

const rules: PricingRules = {
  slabs: [
    { upToPaise: 250_000, rateBps: 500 },
    { upToPaise: null, rateBps: 1800 },
  ],
  defaultRateBps: 500,
  pricesIncludeGst: true,
  businessState: 'Karnataka',
  flatShippingFee: 9_900,
  freeShippingFrom: 149_900,
};

const rule = (over: Partial<CouponRule> = {}): CouponRule => ({ type: 'PERCENT', value: 1000, maxDiscount: null, excludeDiscounted: false, categoryIds: [], productIds: [], ...over });
const line = (variantId: string, lineTotal: number, over: Partial<DiscountLine> = {}): DiscountLine => ({ variantId, productId: `p-${variantId}`, categoryId: 'tees', lineTotal, onSale: false, ...over });

describe('discount amount', () => {
  it('percentage, rounded down to the paisa', () => {
    expect(couponDiscount(99_999, rule({ value: 1000 }))).toBe(9_999); // 9,999.9 → 9,999
    expect(couponDiscount(100_000, rule({ value: 1250 }))).toBe(12_500);
  });
  it('percentage with a cap', () => {
    expect(couponDiscount(1_000_000, rule({ value: 2000, maxDiscount: 50_000 }))).toBe(50_000); // 20% of ₹10,000 = ₹2,000 → capped at ₹500
    expect(couponDiscount(100_000, rule({ value: 2000, maxDiscount: 50_000 }))).toBe(20_000); // under the cap
  });
  it('flat larger than the eligible amount takes it to zero, never below', () => {
    expect(couponDiscount(30_000, rule({ type: 'FLAT', value: 50_000 }))).toBe(30_000);
    expect(couponDiscount(0, rule({ type: 'FLAT', value: 50_000 }))).toBe(0);
  });
  it('100% off is the whole eligible amount', () => {
    expect(couponDiscount(123_457, rule({ value: 10_000 }))).toBe(123_457);
  });
});

describe('which lines are eligible', () => {
  it('no categories or products = everything', () => {
    expect(isEligible(line('a', 100), rule())).toBe(true);
  });
  it('category-limited (the caller passes subcategories too) and product-limited', () => {
    const r = rule({ categoryIds: ['jackets', 'jackets-puffer'] });
    expect(isEligible(line('a', 100, { categoryId: 'jackets-puffer' }), r)).toBe(true);
    expect(isEligible(line('b', 100, { categoryId: 'tees' }), r)).toBe(false);
    expect(isEligible(line('c', 100, { productId: 'p-special' }), rule({ productIds: ['p-special'] }))).toBe(true);
    // Either list matches.
    expect(isEligible(line('d', 100, { productId: 'p-special' }), rule({ categoryIds: ['jackets'], productIds: ['p-special'] }))).toBe(true);
  });
  it('can exclude items already on sale', () => {
    expect(isEligible(line('a', 100, { onSale: true }), rule({ excludeDiscounted: true }))).toBe(false);
    expect(isEligible(line('a', 100, { onSale: true }), rule())).toBe(true);
  });
  it('a category-limited coupon only discounts its lines', () => {
    const r = applyCoupon([line('tee', 100_000), line('jkt', 300_000, { categoryId: 'jackets' })], rule({ value: 1000, categoryIds: ['jackets'] }));
    expect(r).toMatchObject({ eligibleTotal: 300_000, discount: 30_000 });
    expect(r.lineDiscounts.get('tee')).toBe(0);
    expect(r.lineDiscounts.get('jkt')).toBe(30_000);
  });
});

describe('allocation across lines (largest remainder)', () => {
  it('splits exactly, extra paise to the largest remainders', () => {
    // ₹1 over three equal lines: 33 + 33 + 33 = 99, one paisa left → ties broken by key.
    const a = allocate(100, [
      { key: 'b', amount: 1000 },
      { key: 'a', amount: 1000 },
      { key: 'c', amount: 1000 },
    ]);
    expect([...a.values()].reduce((s, x) => s + x, 0)).toBe(100);
    expect(a.get('a')).toBe(34);
    expect(a.get('b')).toBe(33);
    expect(a.get('c')).toBe(33);
  });
  it('proportional to line amounts', () => {
    const a = allocate(1_000, [
      { key: 'x', amount: 30_000 },
      { key: 'y', amount: 10_000 },
    ]);
    expect(a.get('x')).toBe(750);
    expect(a.get('y')).toBe(250);
  });
  it('a ₹500 flat coupon over ₹1,299 + ₹899 + ₹499.50 (awkward numbers) adds up exactly', () => {
    const lines = [line('a', 129_900), line('b', 89_900), line('c', 49_950)];
    const r = applyCoupon(lines, rule({ type: 'FLAT', value: 50_000 }));
    expect([...r.lineDiscounts.values()].reduce((s, x) => s + x, 0)).toBe(50_000);
    for (const l of lines) expect(r.lineDiscounts.get(l.variantId)!).toBeLessThanOrEqual(l.lineTotal);
  });
  it('property: for 2,000 random bags the shares always sum exactly and never exceed a line', () => {
    let seed = 42;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let t = 0; t < 2000; t++) {
      const n = 1 + Math.floor(rand() * 8);
      const ls = Array.from({ length: n }, (_, i) => ({ key: `v${i}`, amount: 1 + Math.floor(rand() * 5_000_000) }));
      const sum = ls.reduce((s, l) => s + l.amount, 0);
      const total = Math.floor(rand() * (sum + 1));
      const a = allocate(total, ls);
      expect([...a.values()].reduce((s, x) => s + x, 0)).toBe(total);
      for (const l of ls) {
        const share = a.get(l.key)!;
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(l.amount);
        // Within one paisa of the exact proportional share.
        expect(Math.abs(share - (total * l.amount) / sum)).toBeLessThan(1);
      }
    }
  });
  it('refuses to hand out more than the lines are worth', () => {
    expect(() => allocate(101, [{ key: 'a', amount: 100 }])).toThrow();
  });
});

describe('order pricing with a coupon', () => {
  const base = (unitPrice: number, quantity = 1, discount = 0, variantId = `v${unitPrice}`) => ({ variantId, unitPrice, quantity, gstRateOverride: null, discount });

  it('GST is on the discounted amount, and the slab uses the price per piece AFTER the discount', () => {
    // ₹2,800 shirt: 18% without a coupon (taxable ₹2,667 > ₹2,500)…
    expect(priceOrder([base(280_000)], 'Karnataka', null, rules).lines[0]!.gstRate).toBe(1800);
    // …but 5% with ₹400 off (₹2,400 per piece).
    const p = priceOrder([base(280_000, 1, 40_000)], 'Karnataka', null, rules);
    expect(p.lines[0]).toMatchObject({ gstRate: 500, discount: 40_000, taxableValue: 228_571, gstAmount: 11_429 });
    expect(p).toMatchObject({ subtotal: 280_000, discount: 40_000, shipping: 0, grandTotal: 240_000, taxTotal: 11_429 });
  });
  it('the per-piece price for the slab is rounded up (the cautious side)', () => {
    expect(netUnitPrice(300_001, 1, 2)).toBe(150_000);
    expect(netUnitPrice(300_001, 0, 2)).toBe(150_001);
  });
  it('free shipping is judged after the discount; shipping itself is never discounted', () => {
    const noCoupon = priceOrder([base(160_000)], 'Karnataka', null, rules);
    expect(noCoupon.shipping).toBe(0); // ₹1,600 ≥ ₹1,499
    const withCoupon = priceOrder([base(160_000, 1, 20_000)], 'Karnataka', null, rules);
    expect(withCoupon.shipping).toBe(9_900); // ₹1,400 < ₹1,499
    expect(withCoupon.grandTotal).toBe(140_000 + 9_900);
  });
  it('a flat coupon larger than the bag leaves only shipping to pay', () => {
    const p = priceOrder([base(30_000, 1, 30_000)], 'Karnataka', null, rules);
    expect(p).toMatchObject({ discount: 30_000, taxTotal: 0, shipping: 9_900, grandTotal: 9_900 });
  });
  it('line parts still add up with discounts (CGST + SGST = GST per line)', () => {
    const p = priceOrder([base(129_900, 1, 23_456, 'a'), base(89_900, 3, 12_345, 'b')], 'Karnataka', null, rules);
    for (const l of p.lines) expect(l.cgst + l.sgst + l.igst).toBe(l.gstAmount);
    expect(p.grandTotal).toBe(p.subtotal - p.discount + p.shipping);
  });
  it('the fingerprint changes when the discount does', () => {
    const a = pricingFingerprint(priceOrder([base(100_000, 1, 0)], 'Karnataka', null, rules));
    const b = pricingFingerprint(priceOrder([base(100_000, 1, 10_000)], 'Karnataka', null, rules));
    expect(a).not.toBe(b);
  });
  it('rejects impossible line discounts', () => {
    expect(() => priceOrder([base(1_000, 1, 1_001)], 'Karnataka', null, rules)).toThrow();
    expect(() => priceOrder([base(1_000, 1, -1)], 'Karnataka', null, rules)).toThrow();
  });
});

describe('codes', () => {
  it('are case-insensitive and trimmed; junk is refused', () => {
    expect(normalizeCode('  welcome10 ')).toBe('WELCOME10');
    expect(normalizeCode('NEW-YEAR_26')).toBe('NEW-YEAR_26');
    for (const bad of ['ab', 'with space', '-LEADING', 'x'.repeat(21), 42, null, "'; DROP TABLE"]) expect(normalizeCode(bad)).toBeNull();
  });
});
