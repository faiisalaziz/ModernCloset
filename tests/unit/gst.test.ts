import { describe, expect, it } from 'vitest';
import { gstForLine, gstRateFor, type GstConfig } from '../../src/server/tax/gst';

const slabs = [
  { upToPaise: 250_000, rateBps: 500 }, // up to ₹2,500 → 5%
  { upToPaise: null, rateBps: 1800 }, // above → 18%
];
const inclusive: GstConfig = { slabs, pricesIncludeGst: true };
const exclusive: GstConfig = { slabs, pricesIncludeGst: false };

describe('gstRateFor', () => {
  it('uses 5% at or below ₹2,500 and 18% above (prices excluding GST)', () => {
    expect(gstRateFor(149_900, exclusive)).toBe(500);
    expect(gstRateFor(250_000, exclusive)).toBe(500);
    expect(gstRateFor(250_001, exclusive)).toBe(1800);
  });

  it('compares the value before GST when prices include GST', () => {
    // ₹2,625 incl. 5% GST = ₹2,500 taxable → still 5%.
    expect(gstRateFor(262_500, inclusive)).toBe(500);
    // ₹2,626 incl. → taxable ₹2,500.95 at 5% → over the limit → 18%.
    expect(gstRateFor(262_600, inclusive)).toBe(1800);
  });

  it('a discount that brings the piece under the limit drops it to 5%', () => {
    const price = 299_900;
    expect(gstRateFor(price, exclusive)).toBe(1800);
    expect(gstRateFor(price - 60_000, exclusive)).toBe(500);
  });

  it('a product override always wins', () => {
    expect(gstRateFor(999_900, exclusive, 1200)).toBe(1200);
    expect(gstRateFor(100, exclusive, 0)).toBe(0);
  });

  it('works whatever order the slabs are stored in', () => {
    expect(gstRateFor(100_000, { slabs: [...slabs].reverse(), pricesIncludeGst: false })).toBe(500);
  });

  it('rejects slab lists with no open-ended top slab, and bad prices', () => {
    expect(() => gstRateFor(900_000, { slabs: [{ upToPaise: 250_000, rateBps: 500 }], pricesIncludeGst: false })).toThrow();
    expect(() => gstRateFor(-1, exclusive)).toThrow();
    expect(() => gstRateFor(10.5, exclusive)).toThrow();
  });
});

describe('gstForLine', () => {
  it('extracts GST from a tax-inclusive line', () => {
    // ₹1,499 incl. 5%: taxable ₹1,427.62, GST ₹71.38
    expect(gstForLine(149_900, 500, true)).toEqual({ gstAmount: 7_138, taxableValue: 142_762, total: 149_900 });
  });

  it('adds GST on top of a tax-exclusive line', () => {
    expect(gstForLine(300_000, 1800, false)).toEqual({ gstAmount: 54_000, taxableValue: 300_000, total: 354_000 });
  });

  it('always returns whole paise', () => {
    for (let p = 1; p < 5_000; p += 37) {
      const { gstAmount, taxableValue } = gstForLine(p, 500, true);
      expect(Number.isInteger(gstAmount) && Number.isInteger(taxableValue)).toBe(true);
      expect(gstAmount + taxableValue).toBe(p);
    }
  });
});
