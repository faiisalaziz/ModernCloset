// India time (IST, UTC+05:30, no daylight saving) for reports and the dashboard. Days are always
// India days: an order paid at 11:30 pm IST belongs to that day, not the next.

const OFFSET_MS = 330 * 60_000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** The India calendar day of an instant: "2026-12-03". */
export function istYmd(d: Date): string {
  return new Date(d.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** The instant an India day starts (midnight IST). */
export function istDayStart(ymd: string): Date {
  return new Date(`${ymd}T00:00:00+05:30`);
}

export function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isYmd(s: unknown): s is string {
  return typeof s === 'string' && YMD.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
}

/** Every day from `from` to `to` (both included). */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 1000; d = addDays(d, 1)) out.push(d);
  return out;
}

export type DayRange = { from: string; to: string; start: Date; end: Date; days: number };

/** A range of whole India days: start = midnight IST of `from`, end = midnight IST after `to` (exclusive). */
export function dayRange(from: string, to: string): DayRange {
  return { from, to, start: istDayStart(from), end: istDayStart(addDays(to, 1)), days: daysBetween(from, to).length };
}

export const MAX_RANGE_DAYS = 366;

/**
 * Reads ?from=&to= (yyyy-mm-dd, India days). Missing or invalid → the last `defaultDays` days up to today.
 * Swapped dates are put in order; ranges longer than a year are cut to a year ending at `to`.
 */
export function parseDayRange(params: { from?: unknown; to?: unknown }, defaultDays = 30, now = new Date()): DayRange {
  const today = istYmd(now);
  let to = isYmd(params.to) ? params.to : today;
  let from = isYmd(params.from) ? params.from : addDays(to, -(defaultDays - 1));
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to).length > MAX_RANGE_DAYS) from = addDays(to, -(MAX_RANGE_DAYS - 1));
  return dayRange(from, to);
}

/** "2026-12-03" → "3 Dec 2026". */
export function formatYmd(ymd: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  return new Intl.DateTimeFormat('en-IN', { ...opts, timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));
}
