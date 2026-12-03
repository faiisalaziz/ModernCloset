import { writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from '../../src/lib/csv';
import { ALLOWED_TRANSITIONS, ORDER_STATUSES, STAFF_TRANSITIONS, TRACKING_PATTERN, COURIER_PATTERN, staffTransition, staffTransitionsFrom } from '../../src/lib/orders/status';
import { can } from '../../src/lib/permissions';
import { buildInvoice, type InvoiceSource } from '../../src/server/invoices/data';
import { money, pdfSafe, renderInvoicePdf } from '../../src/server/invoices/pdf';
import { amountInWords, numberToIndianWords } from '../../src/server/invoices/words';
import { checkRefundAmount, type Refundable } from '../../src/server/payments/admin-refund';

describe('staff status changes', () => {
  it('every staff change is an allowed transition', () => {
    for (const t of STAFF_TRANSITIONS) expect(ALLOWED_TRANSITIONS[t.from]).toContain(t.to);
  });
  it('nobody sets PAID or REFUNDED by hand (only verified payments and processed refunds do)', () => {
    expect(STAFF_TRANSITIONS.some((t) => t.to === 'PAID' || t.to === 'REFUNDED')).toBe(false);
  });
  it('shipping needs tracking; nothing else does', () => {
    expect(STAFF_TRANSITIONS.filter((t) => t.needsTracking).map((t) => t.to)).toEqual(['SHIPPED']);
  });
  it('rejects skips and moves backwards', () => {
    expect(staffTransition('PAID', 'SHIPPED')).toBeUndefined();
    expect(staffTransition('PENDING', 'PROCESSING')).toBeUndefined();
    expect(staffTransition('DELIVERED', 'SHIPPED')).toBeUndefined();
    expect(staffTransition('SHIPPED', 'CANCELLED')).toBeUndefined();
    expect(staffTransition('CANCELLED', 'PAID')).toBeUndefined();
    for (const s of ['REFUNDED', 'CANCELLED', 'FAILED'] as const) expect(staffTransitionsFrom(s)).toEqual([]);
  });
  it('STAFF can run orders and returns; customers can do nothing', () => {
    for (const t of STAFF_TRANSITIONS) {
      expect(can({ role: 'STAFF' }, t.permission)).toBe(true);
      expect(can({ role: 'CUSTOMER' }, t.permission)).toBe(false);
    }
    expect(can({ role: 'STAFF' }, 'refunds.issue')).toBe(false);
    expect(can({ role: 'ADMIN' }, 'refunds.issue')).toBe(true);
  });
  it('every status has a rule entry', () => {
    for (const s of ORDER_STATUSES) expect(ALLOWED_TRANSITIONS[s]).toBeDefined();
  });
  it('tracking and courier formats', () => {
    expect(TRACKING_PATTERN.test('AWB-12345')).toBe(true);
    expect(TRACKING_PATTERN.test('12 34')).toBe(false);
    expect(TRACKING_PATTERN.test('<script>')).toBe(false);
    expect(COURIER_PATTERN.test('Blue Dart')).toBe(true);
    expect(COURIER_PATTERN.test('x')).toBe(false);
  });
});

describe('amount in words (Indian system)', () => {
  it.each([
    [0, 'Zero'],
    [7, 'Seven'],
    [19, 'Nineteen'],
    [21, 'Twenty-One'],
    [100, 'One Hundred'],
    [1_499, 'One Thousand Four Hundred Ninety-Nine'],
    [10_000, 'Ten Thousand'],
    [1_00_000, 'One Lakh'],
    [12_34_567, 'Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven'],
    [1_00_00_000, 'One Crore'],
    [99_99_99_999, 'Ninety-Nine Crore Ninety-Nine Lakh Ninety-Nine Thousand Nine Hundred Ninety-Nine'],
    [1_20_00_00_000, 'One Hundred Twenty Crore'],
  ])('%i → %s', (n, words) => expect(numberToIndianWords(n)).toBe(words));

  it('rupees and paise', () => {
    expect(amountInWords(149_950)).toBe('Rupees One Thousand Four Hundred Ninety-Nine and Fifty Paise Only');
    expect(amountInWords(209_900)).toBe('Rupees Two Thousand Ninety-Nine Only');
    expect(amountInWords(1)).toBe('Rupees Zero and One Paise Only');
  });
  it('refuses fractions and negatives', () => {
    expect(() => amountInWords(-1)).toThrow();
    expect(() => amountInWords(1.5)).toThrow();
  });
});

describe('CSV export safety', () => {
  it('neutralises spreadsheet formulas', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('+919876543210')).toBe("'+919876543210");
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });
  it('quotes commas, quotes and new lines; numbers stay numbers', () => {
    expect(csvCell('Pune, MH')).toBe('"Pune, MH"');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell(1499.5)).toBe('1499.5');
    expect(csvCell(null)).toBe('');
    expect(toCsv([['a', 1], ['b', null]])).toBe('a,1\r\nb,\r\n');
  });
});

describe('refund limits', () => {
  const two: Refundable = {
    total: 150_000,
    payments: [
      { id: 'p1', razorpayPaymentId: 'pay_1', captured: 100_000, refunded: 0, available: 100_000 },
      { id: 'p2', razorpayPaymentId: 'pay_2', captured: 100_000, refunded: 50_000, available: 50_000 },
    ],
  };
  it('allows full and partial refunds within what is left', () => {
    expect(checkRefundAmount(100_000, two)).toEqual({ ok: true, paymentId: 'p1' });
    expect(checkRefundAmount(1, two)).toEqual({ ok: true, paymentId: 'p1' });
  });
  it('refuses zero, negative, fractional and missing amounts', () => {
    for (const a of [0, -100, 10.5, null]) expect(checkRefundAmount(a, two).ok).toBe(false);
  });
  it('refuses more than is refundable', () => {
    expect(checkRefundAmount(150_001, two)).toMatchObject({ ok: false, message: expect.stringMatching(/at most ₹1,500/) });
  });
  it('one refund is limited to a single payment', () => {
    expect(checkRefundAmount(120_000, two)).toMatchObject({ ok: false, message: expect.stringMatching(/single payment/) });
  });
  it('nothing left → refused', () => {
    expect(checkRefundAmount(100, { total: 0, payments: [] })).toMatchObject({ ok: false, message: expect.stringMatching(/Nothing/) });
  });
});

// An intra-state order (Karnataka → Karnataka): 2 × ₹1,000 tee at 5% + 1 × ₹3,000 jacket at 18%, ₹99 shipping.
const item = (over: Partial<InvoiceSource['items'][number]>): InvoiceSource['items'][number] => ({
  productName: 'Tee',
  colorName: 'Black',
  size: 'M',
  sku: 'MC-TEE-BLK-M-001',
  hsnCode: '6109',
  unitPrice: 100_000,
  quantity: 2,
  lineTotal: 200_000,
  discountAmount: 0,
  gstRate: 500,
  gstAmount: 9_524,
  taxableValue: 190_476,
  cgstAmount: 4_762,
  sgstAmount: 4_762,
  igstAmount: 0,
  ...over,
});
const source = (over: Partial<InvoiceSource['order']> = {}, items = [item({}), item({ productName: 'Puffer “Arctic” — navy', hsnCode: '6201', unitPrice: 300_000, quantity: 1, lineTotal: 300_000, gstRate: 1800, gstAmount: 45_763, taxableValue: 254_237, cgstAmount: 22_881, sgstAmount: 22_882 })]): InvoiceSource => ({
  invoice: { invoiceNumber: 'MC/26-27/000042', issuedAt: new Date('2026-12-01T06:30:00Z'), seller: { name: 'Modern Closet', gstin: '29ABCDE1234F1Z5', address: '12 MG Road, Bengaluru 560001', state: 'Karnataka' } },
  order: {
    orderNumber: 'WEB-2026-000042',
    placedAt: new Date('2026-12-01T06:00:00Z'),
    email: 'a@example.com',
    phone: '9876543210',
    shippingAddress: { fullName: 'Asha Rao', phone: '9876543210', line1: '4 Lake View', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
    billingAddress: { fullName: 'Asha Rao', phone: '9876543210', line1: '4 Lake View', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
    placeOfSupply: 'Karnataka',
    pricesIncludeGst: true,
    shippingTotal: 9_900,
    discountTotal: 0,
    couponCode: null,
    taxableTotal: 444_713,
    cgstTotal: 27_643,
    sgstTotal: 27_644,
    igstTotal: 0,
    taxTotal: 55_287,
    grandTotal: 509_900,
    ...over,
  },
  items,
  fallbackSeller: { name: 'Fallback', gstin: '', address: '', state: '' },
});

describe('invoice data', () => {
  it('lines + shipping add up to the order total; tax parts match the order', () => {
    const inv = buildInvoice(source());
    expect(inv.lines).toHaveLength(3);
    expect(inv.lines.reduce((s, l) => s + l.total, 0)).toBe(inv.totals.grand);
    expect(inv.totals.cgst + inv.totals.sgst + inv.totals.igst).toBe(inv.totals.tax);
    expect(inv.intraState).toBe(true);
    expect(inv.placeOfSupply).toBe('Karnataka (29)');
    expect(inv.seller.gstin).toBe('29ABCDE1234F1Z5');
    expect(inv.lines.map((l) => l.hsn)).toEqual(['6109', '6201', '']);
    expect(inv.amountInWords).toBe('Rupees Five Thousand Ninety-Nine Only');
  });

  it('shipping GST (when the order had it) is shown on the shipping line', () => {
    // Same order, but ₹99 shipping carried 18% GST (1,510 paise, intra-state).
    const s = source({ cgstTotal: 27_643 + 755, sgstTotal: 27_644 + 755, taxTotal: 55_287 + 1_510 });
    const ship = buildInvoice(s).lines.at(-1)!;
    expect(ship).toMatchObject({ description: 'Shipping and handling', cgst: 755, sgst: 755, taxableValue: 9_900 - 1_510, rate: 1800, total: 9_900 });
  });

  it('other state → IGST', () => {
    const inv = buildInvoice(
      source({ placeOfSupply: 'Goa', cgstTotal: 0, sgstTotal: 0, igstTotal: 55_287 }, [
        item({ cgstAmount: 0, sgstAmount: 0, igstAmount: 9_524 }),
        item({ unitPrice: 300_000, quantity: 1, lineTotal: 300_000, gstRate: 1800, gstAmount: 45_763, taxableValue: 254_237, cgstAmount: 0, sgstAmount: 0, igstAmount: 45_763 }),
      ]),
    );
    expect(inv.intraState).toBe(false);
    expect(inv.placeOfSupply).toBe('Goa (30)');
  });

  it('uses the seller snapshot, not today’s settings; falls back for old invoices', () => {
    expect(buildInvoice(source()).seller.name).toBe('Modern Closet');
    const old = source();
    old.invoice.seller = null;
    expect(buildInvoice(old).seller.name).toBe('Fallback');
  });
});

describe('invoice PDF', () => {
  it('money format uses Indian grouping', () => {
    expect(money(12_34_567_89)).toBe('12,34,567.89');
    expect(money(9_900)).toBe('99.00');
    expect(money(5)).toBe('0.05');
  });
  it('replaces characters the PDF font cannot show', () => {
    expect(pdfSafe('“Arctic” — ₹1 · नमस्ते')).toBe('"Arctic" - Rs.1 - ??????');
  });
  it('renders a valid PDF (also with many lines → several pages)', async () => {
    const bytes = await renderInvoicePdf(buildInvoice(source()));
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe('Tax invoice MC/26-27/000042');

    const many = source({}, Array.from({ length: 40 }, (_, i) => item({ sku: `SKU-${i}` })));
    const big = await PDFDocument.load(await renderInvoicePdf(buildInvoice(many)));
    expect(big.getPageCount()).toBeGreaterThan(1);
    if (process.env.SAVE_SAMPLE_INVOICE) writeFileSync(process.env.SAVE_SAMPLE_INVOICE, bytes);
  });
});
