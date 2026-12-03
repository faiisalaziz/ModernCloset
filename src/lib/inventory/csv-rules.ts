// Bulk stock update by CSV: reading and checking the file (shared by the browser preview and the server).
//
//   sku,quantity,reason,cost       ← "quantity" sets the stock to that number
//   sku,change,reason,cost         ← "change" adds (+5) or removes (-2)
//
// reason (optional): restock, damaged, correction, transfer. Default: correction for "quantity",
// restock for a positive change, correction for a negative one. cost (optional): rupees per piece.

import { parseCsv } from '@/lib/csv';
import { rupeesToPaise } from '@/lib/money';

export const MAX_CSV_ROWS = 2000;
export const MAX_CSV_BYTES = 512 * 1024;
export const CSV_REASONS = ['RESTOCK', 'DAMAGED', 'CORRECTION', 'TRANSFER'] as const;
export type CsvReason = (typeof CSV_REASONS)[number];

export type StockCsvRow = {
  line: number;
  sku: string;
  mode: 'set' | 'change';
  value: number;
  reason: CsvReason;
  /** undefined = leave the cost as it is. */
  cost?: number;
};
export type StockCsvError = { line: number; sku: string; message: string };
export type StockCsvParse = { rows: StockCsvRow[]; errors: StockCsvError[]; fileError?: string };

const INT = /^[+-]?\d{1,7}$/;

export function parseStockCsv(text: string): StockCsvParse {
  if (text.length > MAX_CSV_BYTES) return { rows: [], errors: [], fileError: 'The file is larger than 512 KB. Split it into smaller files.' };
  const parsed = parseCsv(text);
  if (parsed.error) return { rows: [], errors: [], fileError: parsed.error };
  const [head, ...body] = parsed.rows;
  if (!head) return { rows: [], errors: [], fileError: 'The file is empty.' };
  const cols = head.cells.map((c) => c.trim().toLowerCase());
  const idx = (name: string) => cols.indexOf(name);
  const iSku = idx('sku');
  const iQty = idx('quantity');
  const iChange = idx('change');
  const iReason = idx('reason');
  const iCost = idx('cost');
  if (iSku < 0 || (iQty < 0 && iChange < 0)) return { rows: [], errors: [], fileError: 'The first row must be a header with "sku" and either "quantity" or "change" (optional: "reason", "cost").' };
  if (iQty >= 0 && iChange >= 0) return { rows: [], errors: [], fileError: 'Use either a "quantity" column or a "change" column, not both.' };
  if (body.length === 0) return { rows: [], errors: [], fileError: 'The file has a header but no rows.' };
  if (body.length > MAX_CSV_ROWS) return { rows: [], errors: [], fileError: `At most ${MAX_CSV_ROWS.toLocaleString('en-IN')} rows per file (this one has ${body.length.toLocaleString('en-IN')}).` };

  const rows: StockCsvRow[] = [];
  const errors: StockCsvError[] = [];
  const seen = new Map<string, number>();
  for (const r of body) {
    const cell = (i: number) => (i >= 0 ? (r.cells[i] ?? '').trim() : '');
    const sku = cell(iSku).toUpperCase();
    const fail = (message: string) => errors.push({ line: r.line, sku, message });
    if (!sku) {
      fail('SKU is empty.');
      continue;
    }
    if (seen.has(sku)) {
      fail(`SKU appears twice (also on line ${seen.get(sku)}).`);
      continue;
    }
    seen.set(sku, r.line);

    const mode = iQty >= 0 ? 'set' : 'change';
    const rawValue = cell(mode === 'set' ? iQty : iChange);
    if (!INT.test(rawValue)) {
      fail(mode === 'set' ? 'Quantity must be a whole number.' : 'Change must be a whole number like 5 or -2.');
      continue;
    }
    const value = Number(rawValue);
    if (mode === 'set' && value < 0) {
      fail('Quantity can’t be negative.');
      continue;
    }

    let reason: CsvReason;
    const rawReason = cell(iReason).toUpperCase().replace(/\s+/g, '_');
    if (rawReason) {
      const r2 = rawReason === 'STORE_TRANSFER' ? 'TRANSFER' : rawReason;
      if (!(CSV_REASONS as readonly string[]).includes(r2)) {
        fail('Reason must be restock, damaged, correction or transfer.');
        continue;
      }
      reason = r2 as CsvReason;
    } else reason = mode === 'change' && value > 0 ? 'RESTOCK' : 'CORRECTION';

    let cost: number | undefined;
    const rawCost = cell(iCost);
    if (rawCost) {
      const p = rupeesToPaise(rawCost);
      if (p === null) {
        fail('Cost must be an amount in rupees, e.g. 650 or 650.50.');
        continue;
      }
      cost = p;
    }
    rows.push({ line: r.line, sku, mode, value, reason, cost });
  }
  return { rows, errors };
}

/** The stock change a row means for the current stock. */
export function rowChange(row: Pick<StockCsvRow, 'mode' | 'value'>, currentStock: number): number {
  return row.mode === 'set' ? row.value - currentStock : row.value;
}

/** Problem with a row against the live variant, or null. */
export function rowProblem(row: StockCsvRow, v: { stock: number; reservedStock: number; isActive?: boolean } | undefined): string | null {
  if (!v) return 'No variant has this SKU.';
  const change = rowChange(row, v.stock);
  const next = v.stock + change;
  if (next < 0) return `That would make stock negative (now ${v.stock}).`;
  if (next < v.reservedStock) return `${v.reservedStock} are held for unpaid orders, so stock can’t go below ${v.reservedStock}.`;
  if (next > 1_000_000) return 'That would be more than 1,000,000 in stock.';
  if (change > 0 && row.reason === 'DAMAGED') return 'Damaged only removes units.';
  if (change < 0 && row.reason === 'RESTOCK') return 'Restock only adds units.';
  return null;
}
