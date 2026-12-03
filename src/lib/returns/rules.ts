// Return rules that don't need the database (unit-tested).

import { addDays, istDayStart, istYmd } from '@/lib/ist';

/**
 * The moment the return window closes: the end of the Nth India day after the delivery day.
 * Delivered 3 Dec (any time) with a 7-day window → open until 10 Dec 23:59:59 IST.
 */
export function returnDeadline(deliveredAt: Date, windowDays: number): Date {
  return istDayStart(addDays(istYmd(deliveredAt), windowDays + 1));
}

export function withinReturnWindow(deliveredAt: Date | null, windowDays: number, now = new Date()): boolean {
  return !!deliveredAt && now < returnDeadline(deliveredAt, windowDays);
}

/** Order statuses from which a customer may start a return (a second one is allowed after a first). */
export const RETURNABLE_ORDER_STATUSES = ['DELIVERED', 'RETURN_REQUESTED', 'RETURNED'] as const;

export type LineMoney = {
  quantity: number;
  taxableValue: number;
  gstAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
};

export type UnitsValue = { value: number; taxableValue: number; cgstAmount: number; sgstAmount: number; igstAmount: number };

/** What the first `k` units of a line are worth (rounded down; all units = exactly the line). */
function firstUnits(line: LineMoney, k: number): UnitsValue {
  if (k >= line.quantity) {
    return { value: line.taxableValue + line.gstAmount, taxableValue: line.taxableValue, cgstAmount: line.cgstAmount, sgstAmount: line.sgstAmount, igstAmount: line.igstAmount };
  }
  const part = (x: number) => Math.floor((x * k) / line.quantity);
  const v = { taxableValue: part(line.taxableValue), cgstAmount: part(line.cgstAmount), sgstAmount: part(line.sgstAmount), igstAmount: part(line.igstAmount) };
  return { ...v, value: v.taxableValue + v.cgstAmount + v.sgstAmount + v.igstAmount };
}

/**
 * The value of `quantity` more units of a line when `alreadyReturned` units were returned before.
 * Worked out as value(first already+qty) − value(first already), so however a line is returned in
 * parts, the parts add up exactly to what the customer paid for it (after their coupon share, GST
 * included) and never more. Each value equals its taxable value plus its GST parts.
 */
export function returnValue(line: LineMoney, alreadyReturned: number, quantity: number): UnitsValue {
  if (quantity <= 0 || alreadyReturned < 0 || alreadyReturned + quantity > line.quantity) throw new Error('returnValue: quantity out of range');
  const a = firstUnits(line, alreadyReturned);
  const b = firstUnits(line, alreadyReturned + quantity);
  return {
    value: b.value - a.value,
    taxableValue: b.taxableValue - a.taxableValue,
    cgstAmount: b.cgstAmount - a.cgstAmount,
    sgstAmount: b.sgstAmount - a.sgstAmount,
    igstAmount: b.igstAmount - a.igstAmount,
  };
}

/** Final sale if the product, or its category or any parent category, is marked non-returnable. */
export function isFinalSale(productNonReturnable: boolean, categoryChain: { nonReturnable: boolean }[]): boolean {
  return productNonReturnable || categoryChain.some((c) => c.nonReturnable);
}

/** Units of a line still free to return: bought − units in requests that weren't rejected. */
export function remainingToReturn(bought: number, inRequests: number): number {
  return Math.max(0, bought - inRequests);
}
