// Size guide tables. Stored as { columns, rows } with measurements in centimetres.
// The first column holds the size label (S, M, 32…); other cells are numbers or ranges ("96-100").
import { z } from 'zod';

export type SizeGuideTable = { columns: string[]; rows: string[][] };

export const DEFAULT_SIZE_GUIDE: SizeGuideTable = {
  columns: ['Size', 'Chest', 'Length', 'Shoulder'],
  rows: [
    ['S', '', '', ''],
    ['M', '', '', ''],
    ['L', '', '', ''],
  ],
};

const MEASURE = /^\d{1,3}(\.\d)?(\s*[-–]\s*\d{1,3}(\.\d)?)?$/;

export const sizeGuideTableSchema = z
  .object({
    columns: z
      .array(z.string().trim().min(1, { error: 'Column names can’t be empty.' }).max(30, { error: 'Column names are at most 30 characters.' }))
      .min(2, { error: 'Add at least one measurement column.' })
      .max(10, { error: 'At most 10 columns.' }),
    rows: z
      .array(z.array(z.string().trim().max(20, { error: 'Cells are at most 20 characters.' })))
      .min(1, { error: 'Add at least one size row.' })
      .max(40, { error: 'At most 40 rows.' }),
  })
  .superRefine((t, ctx) => {
    t.rows.forEach((row, r) => {
      if (row.length !== t.columns.length) {
        ctx.addIssue({ code: 'custom', path: ['rows', r], message: `Row ${r + 1} has the wrong number of cells.` });
        return;
      }
      if (!row[0]) ctx.addIssue({ code: 'custom', path: ['rows', r, 0], message: `Row ${r + 1} needs a size label.` });
      row.slice(1).forEach((cell, c) => {
        if (cell && !MEASURE.test(cell)) {
          ctx.addIssue({ code: 'custom', path: ['rows', r, c + 1], message: `“${cell}” isn’t a measurement. Use a number like 96 or a range like 96-100 (cm).` });
        }
      });
    });
    const labels = t.rows.map((r) => (r[0] ?? '').toUpperCase()).filter(Boolean);
    if (new Set(labels).size !== labels.length) ctx.addIssue({ code: 'custom', path: ['rows'], message: 'Each size can appear only once.' });
  });

const toInches = (cm: string) => {
  const n = Number(cm) / 2.54;
  return (Math.round(n * 10) / 10).toString();
};

/** "96" → "37.8", "96-100" → "37.8–39.4"; anything else is returned unchanged. */
export function cmToInches(cell: string): string {
  const m = cell.trim().match(/^(\d{1,3}(?:\.\d)?)(?:\s*[-–]\s*(\d{1,3}(?:\.\d)?))?$/);
  if (!m) return cell;
  return m[2] ? `${toInches(m[1]!)}–${toInches(m[2])}` : toInches(m[1]!);
}

/** Reads stored JSON safely (old or broken data falls back to an empty table). */
export function readSizeGuideTable(json: unknown): SizeGuideTable {
  const parsed = sizeGuideTableSchema.safeParse(json);
  if (parsed.success) return parsed.data;
  const t = json as Partial<SizeGuideTable> | null;
  if (t && Array.isArray(t.columns) && Array.isArray(t.rows)) return { columns: t.columns.map(String), rows: t.rows.map((r) => (Array.isArray(r) ? r.map(String) : [])) };
  return DEFAULT_SIZE_GUIDE;
}
