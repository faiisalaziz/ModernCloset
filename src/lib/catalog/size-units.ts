// Size-guide pieces the browser needs (no Zod: validation stays in size-guide.ts on the server side).

export type SizeGuideTable = { columns: string[]; rows: string[][] };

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
