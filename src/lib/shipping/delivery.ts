import { z } from 'zod';

/** Indian PIN codes: 6 digits, never starting with 0. */
export const pincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d{5}$/, { error: 'Enter a valid 6-digit pincode.' });

export type PincodeResult =
  | { ok: true; serviceable: true; pincode: string; city: string; state: string; from: string; to: string; shippingFee: number | null; freeAbove: number | null }
  | { ok: true; serviceable: false; pincode: string }
  | { ok: false; error: string };

const fmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });

/** "Thu, 5 Dec" – "Mon, 9 Dec": today (India time) plus the configured number of days. */
export function deliveryWindow(now: Date, minDays: number, maxDays: number): { from: string; to: string } {
  const lo = Math.min(minDays, maxDays);
  const hi = Math.max(minDays, maxDays);
  const day = 86_400_000;
  return { from: fmt.format(new Date(now.getTime() + lo * day)), to: fmt.format(new Date(now.getTime() + hi * day)) };
}
