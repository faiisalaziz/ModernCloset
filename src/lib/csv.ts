// Small CSV reader (RFC 4180): quoted fields, commas and newlines inside quotes,
// "" for a quote, CRLF or LF line endings, and Excel's UTF-8 BOM. Blank lines are skipped.

export type CsvRow = { line: number; cells: string[] };
export type CsvResult = { rows: CsvRow[]; error?: string };

export function parseCsv(input: string): CsvResult {
  const text = input.replace(/^﻿/, '');
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = '';
  let inQuotes = false;
  let line = 1;
  let rowStart = 1;
  let quoteStart = 0;

  const endCell = () => {
    cells.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (cells.some((c) => c.trim() !== '')) rows.push({ line: rowStart, cells });
    cells = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === '') {
      cell = '';
      inQuotes = true;
      quoteStart = line;
    } else if (ch === ',') endCell();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRow();
      line++;
      rowStart = line;
    } else cell += ch;
  }
  if (inQuotes) return { rows, error: `Line ${quoteStart}: a quoted value is never closed.` };
  endRow();
  return { rows };
}
