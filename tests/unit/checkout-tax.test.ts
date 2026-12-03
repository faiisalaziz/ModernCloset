import { describe, expect, it } from 'vitest';
import { canTransition, assertTransition, ALLOWED_TRANSITIONS, ORDER_STATUSES } from '../../src/lib/orders/status';
import { addressSchema, contactSchema, createOrderSchema, normalizePhone } from '../../src/lib/checkout/validation';
import { formatOrderNumber, ORDER_NUMBER_PATTERN } from '../../src/server/orders/number';
import { priceOrder, pricingFingerprint, sameState, shippingCharge, type PricingRules } from '../../src/server/checkout/pricing';
import { splitGst } from '../../src/server/tax/gst';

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
const line = (unitPrice: number, quantity = 1, gstRateOverride: number | null = null, variantId = `v${unitPrice}`) => ({ variantId, unitPrice, quantity, gstRateOverride });

describe('GST split', () => {
  it('same state: half CGST, half SGST, the odd paisa to SGST', () => {
    expect(splitGst(5000, true)).toEqual({ cgst: 2500, sgst: 2500, igst: 0 });
    expect(splitGst(5001, true)).toEqual({ cgst: 2500, sgst: 2501, igst: 0 });
  });
  it('other state: all IGST', () => {
    expect(splitGst(5001, false)).toEqual({ cgst: 0, sgst: 0, igst: 5001 });
  });
  it('compares states by their official names', () => {
    expect(sameState('Orissa', 'Odisha')).toBe(true);
    expect(sameState('Karnataka', 'karnataka ')).toBe(true);
    expect(sameState('Karnataka', 'Delhi')).toBe(false);
    expect(sameState('', 'Delhi')).toBe(false);
  });
});

describe('order pricing: prices include GST', () => {
  it('Karnataka → Karnataka: CGST + SGST taken out of the price', () => {
    const p = priceOrder([line(105_000, 2)], 'Karnataka', null, rules); // ₹1,050 × 2 at 5%
    expect(p.lines[0]).toMatchObject({ lineTotal: 210_000, gstRate: 500, taxableValue: 200_000, gstAmount: 10_000, cgst: 5_000, sgst: 5_000, igst: 0 });
    expect(p).toMatchObject({ subtotal: 210_000, shipping: 0, taxTotal: 10_000, cgst: 5_000, sgst: 5_000, igst: 0, grandTotal: 210_000, intraState: true, placeOfSupply: 'Karnataka' });
  });

  it('Karnataka → Delhi: IGST', () => {
    const p = priceOrder([line(105_000, 2)], 'Delhi', null, rules);
    expect(p).toMatchObject({ taxTotal: 10_000, cgst: 0, sgst: 0, igst: 10_000, grandTotal: 210_000, intraState: false, placeOfSupply: 'Delhi' });
  });

  it('chooses the slab by price per piece before tax, and the override wins', () => {
    // ₹2,625 incl. 5% = ₹2,500 taxable → 5%. One paisa... more and it's above ₹2,500 → 18%.
    expect(priceOrder([line(262_500)], 'Karnataka', null, rules).lines[0]!.gstRate).toBe(500);
    expect(priceOrder([line(262_600)], 'Karnataka', null, rules).lines[0]!.gstRate).toBe(1800);
    expect(priceOrder([line(99_900, 1, 1200)], 'Karnataka', null, rules).lines[0]!.gstRate).toBe(1200);
  });

  it('tax parts always add up across lines', () => {
    const p = priceOrder([line(99_900, 3), line(349_900, 1), line(12_345, 2, 1200)], 'Kerala', null, rules);
    expect(p.cgst + p.sgst + p.igst).toBe(p.taxTotal);
    expect(p.lines.reduce((s, l) => s + l.taxableValue + l.gstAmount, 0)).toBe(p.subtotal);
    for (const l of p.lines) expect(l.cgst + l.sgst + l.igst).toBe(l.gstAmount);
  });
});

describe('order pricing: prices exclude GST', () => {
  const ex = { ...rules, pricesIncludeGst: false };
  it('adds GST on top (same state)', () => {
    const p = priceOrder([line(100_000)], 'Karnataka', null, ex);
    expect(p.lines[0]).toMatchObject({ taxableValue: 100_000, gstAmount: 5_000, cgst: 2_500, sgst: 2_500 });
    expect(p.grandTotal).toBe(100_000 + 5_000 + 9_900);
  });
  it('adds GST on top (other state)', () => {
    const p = priceOrder([line(100_000)], 'Goa', null, ex);
    expect(p).toMatchObject({ igst: 5_000, cgst: 0, grandTotal: 114_900 });
  });
});

describe('shipping rule order', () => {
  it('the pincode’s own charge comes first, even above the free threshold', () => {
    expect(shippingCharge(500_000, 14_900, rules)).toBe(14_900);
    expect(shippingCharge(500_000, 0, rules)).toBe(0);
  });
  it('then free at or above the threshold, then the flat fee', () => {
    expect(shippingCharge(149_900, null, rules)).toBe(0);
    expect(shippingCharge(149_899, null, rules)).toBe(9_900);
    expect(shippingCharge(999_999, null, { ...rules, freeShippingFrom: null })).toBe(9_900);
    expect(shippingCharge(0, 14_900, rules)).toBe(0);
  });
});

describe('totals fingerprint', () => {
  it('changes when a price, quantity or shipping changes, and not otherwise', () => {
    const base = pricingFingerprint(priceOrder([line(99_900, 1, null, 'a')], 'Karnataka', null, rules));
    expect(pricingFingerprint(priceOrder([line(99_900, 1, null, 'a')], 'Karnataka', null, rules))).toBe(base);
    expect(pricingFingerprint(priceOrder([line(89_900, 1, null, 'a')], 'Karnataka', null, rules))).not.toBe(base);
    expect(pricingFingerprint(priceOrder([line(99_900, 2, null, 'a')], 'Karnataka', null, rules))).not.toBe(base);
    expect(pricingFingerprint(priceOrder([line(99_900, 1, null, 'a')], 'Karnataka', 4_900, rules))).not.toBe(base);
    expect(pricingFingerprint(priceOrder([line(99_900, 1, null, 'a')], 'Delhi', null, rules))).not.toBe(base);
  });
});

describe('order statuses', () => {
  it('allows only listed transitions', () => {
    expect(canTransition('PENDING', 'PAID')).toBe(true);
    expect(canTransition('PENDING', 'CANCELLED')).toBe(true);
    expect(canTransition('PAID', 'PENDING')).toBe(false);
    expect(canTransition('DELIVERED', 'SHIPPED')).toBe(false);
    expect(() => assertTransition('REFUNDED', 'PAID')).toThrow(/can’t go from REFUNDED to PAID/);
  });
  it('lists every status and only known targets', () => {
    expect(Object.keys(ALLOWED_TRANSITIONS).sort()).toEqual([...ORDER_STATUSES].sort());
    for (const targets of Object.values(ALLOWED_TRANSITIONS)) for (const t of targets) expect(ORDER_STATUSES).toContain(t);
  });
});

describe('order numbers and checkout input', () => {
  it('formats WEB-2026-000001', () => {
    expect(formatOrderNumber('2026', 1)).toBe('WEB-2026-000001');
    expect(formatOrderNumber('2026', 1234567)).toBe('WEB-2026-1234567');
    expect(ORDER_NUMBER_PATTERN.test('WEB-2026-000042')).toBe(true);
    expect(ORDER_NUMBER_PATTERN.test('WEB-2026-42; drop')).toBe(false);
  });

  it('normalises Indian mobile numbers', () => {
    expect(normalizePhone('+91 98765 43210')).toBe('9876543210');
    expect(normalizePhone('098765-43210')).toBe('9876543210');
    expect(contactSchema.safeParse({ email: 'A@B.com', phone: '+919876543210' }).data).toEqual({ email: 'a@b.com', phone: '9876543210' });
    expect(contactSchema.safeParse({ email: 'a@b.com', phone: '5876543210' }).success).toBe(false);
  });

  it('validates the address and normalises the state', () => {
    const ok = addressSchema.safeParse({ fullName: 'Asha', phone: '9876543210', line1: '12 MG Road', city: 'Bengaluru', state: 'karnataka', pincode: '560001' });
    expect(ok.data).toMatchObject({ state: 'Karnataka', line2: null, landmark: null });
    expect(addressSchema.safeParse({ fullName: 'A', phone: '9876543210', line1: 'x', city: 'y', state: 'Narnia', pincode: '560001' }).success).toBe(false);
    expect(addressSchema.safeParse({ fullName: 'A', phone: '9876543210', line1: 'x', city: 'y', state: 'Goa', pincode: '012345' }).success).toBe(false);
  });

  it('rejects any price or total in the order request', () => {
    const body = {
      idempotencyKey: crypto.randomUUID(),
      quoteFingerprint: 'a'.repeat(64),
      contact: { email: 'a@b.com', phone: '9876543210' },
      address: { fullName: 'Asha', phone: '9876543210', line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
    };
    expect(createOrderSchema.safeParse(body).success).toBe(true);
    expect(createOrderSchema.safeParse({ ...body, grandTotal: 1 }).success).toBe(false);
    expect(createOrderSchema.safeParse({ ...body, items: [{ price: 1 }] }).success).toBe(false);
    expect(createOrderSchema.safeParse({ ...body, address: { ...body.address, shipping: 0 } }).success).toBe(false);
  });
});

describe('GST on shipping (optional setting)', () => {
  it('is off by default: no tax on shipping', () => {
    const p = priceOrder([line(100_000)], 'Karnataka', null, rules);
    expect(p.shippingGst.amount).toBe(0);
    expect(p.taxTotal).toBe(p.lines[0]!.gstAmount);
  });
  it('uses the highest item rate and keeps the total when prices include GST', () => {
    const off = priceOrder([line(100_000), line(300_000)], 'Karnataka', 9_900, rules);
    const on = priceOrder([line(100_000), line(300_000)], 'Karnataka', 9_900, { ...rules, shippingTaxable: true });
    expect(on.shippingGst.rate).toBe(1800);
    expect(on.shippingGst.amount + on.shippingGst.taxableValue).toBe(9_900);
    expect(on.taxTotal).toBe(off.taxTotal + on.shippingGst.amount);
    expect(on.cgst + on.sgst + on.igst).toBe(on.taxTotal);
    expect(on.grandTotal).toBe(off.grandTotal);
  });
  it('adds the shipping GST on top when prices exclude GST (other state → IGST)', () => {
    const p = priceOrder([line(100_000)], 'Goa', null, { ...rules, pricesIncludeGst: false, shippingTaxable: true });
    expect(p.shippingGst).toMatchObject({ rate: 500, amount: 495, igst: 495, cgst: 0 });
    expect(p.grandTotal).toBe(100_000 + 5_000 + 9_900 + 495);
  });
});
