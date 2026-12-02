// Reads and checks a serviceable-pincode CSV. Pure: the server runs it for the preview
// AND again when importing, so nothing unchecked is ever saved.
//
// Columns (header row required, any order, case-insensitive):
//   pincode, city, state            required
//   shipping_charge                 optional, rupees; empty = use the flat fee
//   active                          optional, yes/no/true/false/1/0; default yes
import { parseCsv } from '@/lib/csv';
import { findState, PINCODE_PATTERN } from '@/lib/india';
import { rupeesToPaise } from '@/lib/money';

export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_BYTES = 1024 * 1024;

export type PincodeRow = { line: number; pincode: string; city: string; state: string; shippingCharge: number | null; isActive: boolean };
export type RowError = { line: number; message: string };
export type PincodeCsvResult = { rows: PincodeRow[]; errors: RowError[] };

export const PINCODE_CSV_TEMPLATE = 'pincode,city,state,shipping_charge,active\n400001,Mumbai,Maharashtra,,yes\n560001,Bengaluru,Karnataka,79,yes\n';

const HEADER_ALIASES: Record<string, string> = {
  pincode: 'pincode',
  pin: 'pincode',
  pin_code: 'pincode',
  postcode: 'pincode',
  city: 'city',
  state: 'state',
  shipping_charge: 'shipping_charge',
  shippingcharge: 'shipping_charge',
  shipping: 'shipping_charge',
  charge: 'shipping_charge',
  active: 'active',
  is_active: 'active',
};

const YES = new Set(['', 'yes', 'y', 'true', '1', 'active']);
const NO = new Set(['no', 'n', 'false', '0', 'inactive']);

export function parsePincodeCsv(text: string): PincodeCsvResult {
  const errors: RowError[] = [];
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) return { rows: [], errors: [{ line: 0, message: 'The file is larger than 1 MB. Split it into smaller files.' }] };

  const csv = parseCsv(text);
  if (csv.error) return { rows: [], errors: [{ line: 0, message: csv.error }] };
  const [header, ...body] = csv.rows;
  if (!header) return { rows: [], errors: [{ line: 0, message: 'The file is empty.' }] };

  const columns = header.cells.map((h) => HEADER_ALIASES[h.trim().toLowerCase().replace(/[\s-]+/g, '_')] ?? null);
  const missing = ['pincode', 'city', 'state'].filter((c) => !columns.includes(c));
  if (missing.length) {
    return { rows: [], errors: [{ line: header.line, message: `The first row must be the column names. Missing: ${missing.join(', ')}. Download the template to see the format.` }] };
  }
  if (body.length > MAX_IMPORT_ROWS) return { rows: [], errors: [{ line: 0, message: `At most ${MAX_IMPORT_ROWS} rows per import (this file has ${body.length}).` }] };

  const rows: PincodeRow[] = [];
  const seen = new Map<string, number>();
  for (const { line, cells } of body) {
    const get = (name: string) => (cells[columns.indexOf(name)] ?? '').trim();
    const problems: string[] = [];

    const pincode = get('pincode').replace(/\s/g, '');
    if (!PINCODE_PATTERN.test(pincode)) problems.push(`“${pincode || '(empty)'}” isn’t a 6-digit pincode`);
    else if (seen.has(pincode)) problems.push(`pincode ${pincode} is already on line ${seen.get(pincode)}`);

    const city = get('city');
    if (!city) problems.push('city is missing');
    else if (city.length > 100) problems.push('city is longer than 100 characters');

    const state = findState(get('state'));
    if (!get('state')) problems.push('state is missing');
    else if (!state) problems.push(`“${get('state').slice(0, 40)}” isn’t an Indian state or union territory`);

    let shippingCharge: number | null = null;
    const rawCharge = get('shipping_charge');
    if (rawCharge) {
      shippingCharge = rupeesToPaise(rawCharge);
      if (shippingCharge === null) problems.push(`shipping charge “${rawCharge}” isn’t an amount in rupees`);
      else if (shippingCharge > 1_000_000) problems.push('shipping charge is more than ₹10,000');
    }

    const rawActive = get('active').toLowerCase();
    if (!YES.has(rawActive) && !NO.has(rawActive)) problems.push(`active must be yes or no (got “${rawActive}”)`);

    if (problems.length) {
      errors.push({ line, message: problems.join('; ') });
      continue;
    }
    seen.set(pincode, line);
    rows.push({ line, pincode, city, state: state!.name, shippingCharge, isActive: !NO.has(rawActive) });
  }
  if (!rows.length && !errors.length) errors.push({ line: 0, message: 'The file has a header but no rows.' });
  return { rows, errors };
}
