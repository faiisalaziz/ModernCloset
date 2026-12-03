// Bulk stock update from a CSV: preview (checked against live stock, nothing saved) and apply
// (checked again under row locks; all rows are saved, or none).

import { db } from '@/lib/db';
import { logAudit } from '@/server/audit';
import type { CurrentUser } from '@/server/auth/session';
import { parseStockCsv, rowChange, rowProblem, type StockCsvError, type StockCsvRow } from '@/lib/inventory/csv-rules';
import { applyStockChange, lockVariants } from './inventory';

type Actor = Pick<CurrentUser, 'id'>;

export type PreviewRow = StockCsvRow & {
  product: string;
  variant: string;
  current: number;
  reserved: number;
  next: number;
  change: number;
  costBefore: number | null;
};
export type BulkPreview = { ok: boolean; fileError?: string; rows: PreviewRow[]; errors: StockCsvError[]; changes: number };

async function check(rows: StockCsvRow[], load: (skus: string[]) => Promise<Map<string, { id: string; stock: number; reservedStock: number; costPrice: number | null; product: string; variant: string }>>) {
  const live = await load(rows.map((r) => r.sku));
  const ok: PreviewRow[] = [];
  const errors: StockCsvError[] = [];
  for (const r of rows) {
    const v = live.get(r.sku);
    const problem = rowProblem(r, v);
    if (problem || !v) {
      errors.push({ line: r.line, sku: r.sku, message: problem ?? 'No variant has this SKU.' });
      continue;
    }
    const change = rowChange(r, v.stock);
    ok.push({ ...r, product: v.product, variant: v.variant, current: v.stock, reserved: v.reservedStock, next: v.stock + change, change, costBefore: v.costPrice });
  }
  return { ok, errors, ids: new Map([...live.entries()].map(([sku, v]) => [sku, v.id])) };
}

async function loadBySku(skus: string[]) {
  const vs = await db.productVariant.findMany({
    where: { sku: { in: skus } },
    select: { id: true, sku: true, size: true, stock: true, reservedStock: true, costPrice: true, color: { select: { name: true } }, product: { select: { name: true } } },
  });
  return new Map(vs.map((v) => [v.sku, { id: v.id, stock: v.stock, reservedStock: v.reservedStock, costPrice: v.costPrice, product: v.product.name, variant: `${v.color.name} / ${v.size}` }]));
}

const sortByLine = (a: StockCsvError, b: StockCsvError) => a.line - b.line;
const isChange = (r: PreviewRow) => r.change !== 0 || (r.cost !== undefined && r.cost !== r.costBefore);

export async function previewStockCsv(text: string): Promise<BulkPreview> {
  const parsed = parseStockCsv(text);
  if (parsed.fileError) return { ok: false, fileError: parsed.fileError, rows: [], errors: [], changes: 0 };
  const { ok, errors } = await check(parsed.rows, loadBySku);
  const all = [...parsed.errors, ...errors].sort(sortByLine);
  return { ok: all.length === 0, rows: ok, errors: all, changes: ok.filter(isChange).length };
}

export type BulkApply = { ok: true; applied: number; message: string } | { ok: false; message: string; errors: StockCsvError[] };

/** Re-reads and re-checks the file under row locks; applies every row or none. */
export async function applyStockCsv(actor: Actor, text: string): Promise<BulkApply> {
  const parsed = parseStockCsv(text);
  if (parsed.fileError) return { ok: false, message: parsed.fileError, errors: [] };
  if (parsed.errors.length) return { ok: false, message: 'Fix the errors in the file first. Nothing was changed.', errors: parsed.errors };

  return db.$transaction(
    async (tx): Promise<BulkApply> => {
      const skuRows = await tx.productVariant.findMany({ where: { sku: { in: parsed.rows.map((r) => r.sku) } }, select: { id: true, sku: true } });
      const locked = await lockVariants(tx, skuRows.map((v) => v.id)); // id order: same as checkout, no deadlocks
      const names = await tx.productVariant.findMany({ where: { id: { in: [...locked.keys()] } }, select: { id: true, size: true, color: { select: { name: true } }, product: { select: { name: true } } } });
      const label = new Map(names.map((n) => [n.id, { product: n.product.name, variant: `${n.color.name} / ${n.size}` }]));
      const { ok, errors } = await check(parsed.rows, async () => new Map([...locked.values()].map((v) => [v.sku, { ...v, product: label.get(v.id)!.product, variant: label.get(v.id)!.variant }])));
      if (errors.length) return { ok: false, message: 'Stock changed since the preview. Nothing was changed; check the errors and try again.', errors: errors.sort(sortByLine) };

      let applied = 0;
      for (const r of ok) {
        const v = [...locked.values()].find((x) => x.sku === r.sku)!;
        if (r.change !== 0) await applyStockChange(tx, v, r.change, r.reason, `CSV import, line ${r.line}`, actor, 'CsvImport');
        if (r.cost !== undefined && r.cost !== v.costPrice) {
          await tx.productVariant.update({ where: { id: v.id }, data: { costPrice: r.cost } });
          await logAudit({ actor, action: 'inventory.cost', entity: 'ProductVariant', entityId: v.id, before: { sku: v.sku, costPrice: v.costPrice }, after: { costPrice: r.cost, source: 'CsvImport' }, tx });
        }
        if (isChange(r)) applied++;
      }
      await logAudit({ actor, action: 'inventory.bulk', entity: 'ProductVariant', entityId: 'csv', after: { rows: ok.length, changed: applied }, tx });
      return { ok: true, applied, message: applied ? `Updated ${applied} variant${applied === 1 ? '' : 's'}.` : 'Nothing to change: every row already matches.' };
    },
    { timeout: 60_000 },
  );
}
