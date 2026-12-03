// GST tax invoice as a PDF (A4), drawn with pdf-lib. The built-in Helvetica font has no ₹ sign or
// Indian scripts, so amounts print as "Rs." and any character the font can't show becomes "?".

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { InvoiceDoc, InvoiceParty } from './data';

const A4: [number, number] = [595.28, 841.89];
const M = 40; // page margin
const INK = rgb(0.12, 0.11, 0.1);
const MUTED = rgb(0.42, 0.4, 0.38);
const RULE = rgb(0.82, 0.8, 0.77);
const SHADE = rgb(0.96, 0.95, 0.93);

/** Text Helvetica (WinAnsi) can encode: smart quotes and dashes become plain ones, the rest "?". */
export function pdfSafe(s: string): string {
  return s
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/[‐‑‒–—―]/g, '-')
    .replace(/·/g, '-')
    .replace(/…/g, '...')
    .replace(/₹/g, 'Rs.')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

/** 149950 → "1,499.50" (Indian grouping, always two decimals). */
export function money(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100).toString();
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${sign}${rest ? `${rest},` : ''}${last3}.${String(abs % 100).padStart(2, '0')}`;
}

const pct = (bps: number) => `${bps % 100 ? (bps / 100).toFixed(2) : bps / 100}%`;
const istDate = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });

type Ctx = { doc: PDFDocument; page: PDFPage; y: number; regular: PDFFont; bold: PDFFont };

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = pdfSafe(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= width) cur = next;
    else {
      if (cur) lines.push(cur);
      // A single word wider than the column is cut.
      let word = w;
      while (font.widthOfTextAtSize(word, size) > width && word.length > 1) {
        let i = word.length - 1;
        while (i > 1 && font.widthOfTextAtSize(word.slice(0, i), size) > width) i--;
        lines.push(word.slice(0, i));
        word = word.slice(i);
      }
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

function text(c: Ctx, s: string, x: number, y: number, opts: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; align?: 'left' | 'right'; width?: number } = {}) {
  const size = opts.size ?? 9;
  const font = opts.bold ? c.bold : c.regular;
  const t = pdfSafe(s);
  const dx = opts.align === 'right' && opts.width ? opts.width - font.widthOfTextAtSize(t, size) : 0;
  c.page.drawText(t, { x: x + dx, y, size, font, color: opts.color ?? INK });
}

function partyBlock(c: Ctx, title: string, p: InvoiceParty, x: number, y: number, width: number): number {
  text(c, title.toUpperCase(), x, y, { size: 7.5, bold: true, color: MUTED });
  let yy = y - 13;
  for (const l of wrap(p.name, c.bold, 9.5, width)) {
    text(c, l, x, yy, { size: 9.5, bold: true });
    yy -= 12;
  }
  const rows = [...p.lines, p.state ? `${p.state}${p.stateCode ? ` (State code ${p.stateCode})` : ''}` : '', p.gstin ? `GSTIN: ${p.gstin}` : '', p.phone ? `Phone: ${p.phone}` : '', p.email ? `Email: ${p.email}` : ''].filter(Boolean);
  for (const r of rows) {
    for (const l of wrap(r, c.regular, 8.5, width)) {
      text(c, l, x, yy, { size: 8.5 });
      yy -= 11;
    }
  }
  return yy;
}

export async function renderInvoicePdf(inv: InvoiceDoc): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Tax invoice ${inv.invoiceNumber}`);
  doc.setAuthor(pdfSafe(inv.seller.name));
  doc.setCreator('Modern Closet');
  doc.setProducer('Modern Closet');
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const c: Ctx = { doc, page: doc.addPage(A4), y: A4[1] - M, regular, bold };
  const W = A4[0] - 2 * M;

  // ── Heading ──
  text(c, 'TAX INVOICE', M, c.y - 4, { size: 16, bold: true });
  text(c, 'Original for recipient', M, c.y - 18, { size: 8, color: MUTED });
  const meta: [string, string][] = [
    ['Invoice number', inv.invoiceNumber],
    ['Invoice date', istDate.format(inv.issuedAt)],
    ['Order number', inv.orderNumber],
    ['Order date', istDate.format(inv.placedAt)],
    ['Place of supply', inv.placeOfSupply],
    ['Reverse charge', 'No'],
  ];
  let my = c.y - 2;
  for (const [k, v] of meta) {
    text(c, k, M + W - 250, my, { size: 8.5, color: MUTED });
    text(c, v, M + W - 150, my, { size: 8.5, bold: true, align: 'right', width: 150 });
    my -= 12;
  }
  c.y = Math.min(c.y - 34, my) - 10;

  // ── Parties ──
  const colW = (W - 30) / 3;
  const ends = [
    partyBlock(c, 'Sold by', inv.seller, M, c.y, colW),
    partyBlock(c, 'Bill to', inv.billTo, M + colW + 15, c.y, colW),
    partyBlock(c, 'Ship to', inv.shipTo, M + 2 * (colW + 15), c.y, colW),
  ];
  c.y = Math.min(...ends) - 8;
  if (!inv.seller.gstin) {
    text(c, 'Seller GSTIN not set in Settings.', M, c.y, { size: 8, color: rgb(0.7, 0.2, 0.1) });
    c.y -= 12;
  }

  // ── Lines table ──
  const taxCols: { key: 'cgst' | 'sgst' | 'igst'; label: string }[] = inv.intraState ? [{ key: 'cgst', label: 'CGST' }, { key: 'sgst', label: 'SGST' }] : [{ key: 'igst', label: 'IGST' }];
  const fixed = [
    { label: '#', w: 16, align: 'left' as const },
    { label: 'Item', w: 0, align: 'left' as const },
    { label: 'HSN', w: 44, align: 'left' as const },
    { label: 'Qty', w: 26, align: 'right' as const },
    { label: inv.pricesIncludeGst ? 'Price (incl.)' : 'Price', w: 58, align: 'right' as const },
    ...(inv.coupon ? [{ label: 'Discount', w: 50, align: 'right' as const }] : []),
    { label: 'Taxable', w: 58, align: 'right' as const },
    { label: 'GST', w: 32, align: 'right' as const },
    ...taxCols.map((t) => ({ label: t.label, w: 50, align: 'right' as const })),
    { label: 'Total', w: 60, align: 'right' as const },
  ];
  const used = fixed.reduce((s, col) => s + col.w, 0) + (fixed.length - 1) * 6;
  fixed[1]!.w = W - used;
  const xs: number[] = [];
  {
    let x = M;
    for (const col of fixed) {
      xs.push(x);
      x += col.w + 6;
    }
  }

  const header = () => {
    c.page.drawRectangle({ x: M - 4, y: c.y - 5, width: W + 8, height: 17, color: SHADE });
    fixed.forEach((col, i) => text(c, col.label, xs[i]!, c.y, { size: 8, bold: true, align: col.align, width: col.w }));
    c.y -= 18;
  };
  const ensure = (h: number) => {
    if (c.y - h < M + 40) {
      c.page = doc.addPage(A4);
      c.y = A4[1] - M;
      text(c, `${inv.invoiceNumber} (continued)`, M, c.y, { size: 8, color: MUTED });
      c.y -= 18;
      header();
    }
  };
  header();

  inv.lines.forEach((l, idx) => {
    const desc = wrap(l.description, regular, 8.5, fixed[1]!.w);
    const h = desc.length * 11 + 8;
    ensure(h);
    const cells = [String(idx + 1), '', l.hsn || '-', String(l.quantity), money(l.unitPrice), ...(inv.coupon ? [l.discount ? `-${money(l.discount)}` : '-'] : []), money(l.taxableValue), pct(l.rate), ...taxCols.map((t) => money(l[t.key])), money(l.total)];
    cells.forEach((v, i) => {
      if (i === 1) desc.forEach((d, j) => text(c, d, xs[1]!, c.y - j * 11, { size: 8.5 }));
      else text(c, v, xs[i]!, c.y, { size: 8.5, align: fixed[i]!.align, width: fixed[i]!.w });
    });
    c.y -= h;
    c.page.drawLine({ start: { x: M - 4, y: c.y + 12 }, end: { x: M + W + 4, y: c.y + 12 }, thickness: 0.5, color: RULE });
  });

  // ── Totals ──
  ensure(130);
  c.y -= 6;
  const tx = M + W - 220;
  const totals: [string, number, boolean?][] = [
    ['Taxable value', inv.totals.taxable],
    ...(inv.intraState ? ([['CGST', inv.totals.cgst], ['SGST', inv.totals.sgst]] as [string, number][]) : ([['IGST', inv.totals.igst]] as [string, number][])),
    ['Total GST', inv.totals.tax],
    ['Grand total (Rs.)', inv.totals.grand, true],
  ];
  for (const [k, v, strong] of totals) {
    if (strong) {
      c.page.drawLine({ start: { x: tx, y: c.y + 10 }, end: { x: M + W, y: c.y + 10 }, thickness: 0.8, color: INK });
      c.y -= 3;
    }
    text(c, k, tx, c.y, { size: strong ? 10.5 : 9, bold: !!strong, color: strong ? INK : MUTED });
    text(c, money(v), tx, c.y, { size: strong ? 10.5 : 9, bold: !!strong, align: 'right', width: 220 });
    c.y -= strong ? 16 : 13;
  }
  if (inv.coupon) {
    text(c, `Includes coupon ${inv.coupon.code}: Rs. ${money(inv.coupon.discount)} off, shown per line above. GST is on the discounted value.`, M, c.y, { size: 8.5, color: MUTED });
    c.y -= 14;
  }
  for (const l of wrap(`Amount in words: ${inv.amountInWords}`, bold, 9, W)) {
    text(c, l, M, c.y, { size: 9, bold: true });
    c.y -= 12;
  }

  // ── Notes ──
  c.y -= 8;
  const notes = [
    inv.pricesIncludeGst ? 'Prices include GST. Taxable value = price - GST.' : 'GST is charged on top of the prices shown.',
    'All amounts in Indian Rupees (Rs.).',
    'This is a computer-generated invoice and does not need a signature.',
  ];
  for (const n of notes) {
    ensure(12);
    text(c, n, M, c.y, { size: 8, color: MUTED });
    c.y -= 11;
  }

  // Page numbers.
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const label = `Page ${i + 1} of ${pages.length}`;
    p.drawText(label, { x: A4[0] - M - regular.widthOfTextAtSize(label, 7.5), y: M - 18, size: 7.5, font: regular, color: MUTED });
  });

  return doc.save();
}
