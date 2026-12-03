import { describe, expect, it } from 'vitest';
import { isFinalSale, remainingToReturn, returnDeadline, returnValue, withinReturnWindow } from '../../src/lib/returns/rules';
import { STAFF_TRANSITIONS, canTransition } from '../../src/lib/orders/status';

const ist = (s: string) => new Date(`${s}+05:30`);

describe('return window (India days)', () => {
  it('7 days: delivered 3 Dec at any hour → open until the end of 10 Dec IST', () => {
    for (const delivered of [ist('2026-12-03T00:05:00'), ist('2026-12-03T23:50:00')]) {
      expect(returnDeadline(delivered, 7).toISOString()).toBe(ist('2026-12-11T00:00:00').toISOString());
      expect(withinReturnWindow(delivered, 7, ist('2026-12-10T23:59:59'))).toBe(true);
      expect(withinReturnWindow(delivered, 7, ist('2026-12-11T00:00:00'))).toBe(false);
    }
  });
  it('not delivered yet → closed; 0 days = only the delivery day', () => {
    expect(withinReturnWindow(null, 7)).toBe(false);
    expect(withinReturnWindow(ist('2026-12-03T10:00:00'), 0, ist('2026-12-03T22:00:00'))).toBe(true);
    expect(withinReturnWindow(ist('2026-12-03T10:00:00'), 0, ist('2026-12-04T00:00:01'))).toBe(false);
  });
});

describe('value of returned units', () => {
  // 3 pieces, ₹2,598 paid after the coupon (taxable 2,474.29 + IGST 123.71): awkward to split.
  const line = { quantity: 3, taxableValue: 247_429, gstAmount: 12_371, cgstAmount: 0, sgstAmount: 0, igstAmount: 12_371 };

  it('a full return is exactly what was paid', () => {
    expect(returnValue(line, 0, 3)).toEqual({ value: 259_800, taxableValue: 247_429, cgstAmount: 0, sgstAmount: 0, igstAmount: 12_371 });
  });
  it('returned in parts, the parts add up exactly to what was paid (never more)', () => {
    for (const parts of [[1, 1, 1], [1, 2], [2, 1]]) {
      let done = 0;
      let sum = 0;
      for (const q of parts) {
        const v = returnValue(line, done, q);
        expect(v.value).toBe(v.taxableValue + v.cgstAmount + v.sgstAmount + v.igstAmount);
        sum += v.value;
        done += q;
      }
      expect(sum).toBe(259_800);
    }
  });
  it('refuses more units than were bought', () => {
    expect(() => returnValue(line, 2, 2)).toThrow();
    expect(() => returnValue(line, 0, 0)).toThrow();
  });
  it('remaining units', () => {
    expect(remainingToReturn(3, 1)).toBe(2);
    expect(remainingToReturn(3, 5)).toBe(0);
  });
});

describe('final sale', () => {
  it('product or any category in the chain', () => {
    expect(isFinalSale(false, [{ nonReturnable: false }, { nonReturnable: false }])).toBe(false);
    expect(isFinalSale(true, [])).toBe(true);
    expect(isFinalSale(false, [{ nonReturnable: false }, { nonReturnable: true }])).toBe(true);
  });
});

describe('order statuses for returns', () => {
  it('a second return is possible after a first; returns are no longer set by hand', () => {
    expect(canTransition('RETURNED', 'RETURN_REQUESTED')).toBe(true);
    expect(STAFF_TRANSITIONS.some((t) => t.to === 'RETURN_REQUESTED' || t.to === 'RETURNED')).toBe(false);
  });
});
