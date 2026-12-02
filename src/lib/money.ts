// Money helpers. Storage is always integer paise; people type and read rupees.

/** "1,499" | "1499.5" | "₹ 1499.50" → 149950. Returns null for anything that isn't a valid amount. */
export function rupeesToPaise(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const s = String(input).replace(/[₹,\s]/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/** 149950 → "1499.50", 149900 → "1499" (for form inputs). */
export function paiseToRupeesInput(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return '';
  const whole = Math.trunc(paise / 100);
  const frac = paise % 100;
  return frac ? `${whole}.${String(frac).padStart(2, '0')}` : String(whole);
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** 149900 → "₹1,499" (for display). */
export function formatINR(paise: number): string {
  return inr.format(paise / 100);
}

/** Whole-number discount % from MRP to price, or null when there's no discount. */
export function discountPercent(mrpPaise: number | null, pricePaise: number | null): number | null {
  if (!mrpPaise || !pricePaise || pricePaise >= mrpPaise) return null;
  return Math.round((1 - pricePaise / mrpPaise) * 100);
}
