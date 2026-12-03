import { describe, expect, it } from 'vitest';
import { parseCsv } from '../../src/lib/csv';
import { findState, gstinCheckChar, gstinProblem } from '../../src/lib/india';
import { MAX_IMPORT_ROWS, parsePincodeCsv, PINCODE_CSV_TEMPLATE } from '../../src/lib/shipping/pincode-csv';
import { formToSettings, settingsFormSchema, settingsToForm } from '../../src/server/settings-form';
import { DEFAULT_SETTINGS } from '../../src/server/settings';

describe('GSTIN', () => {
  // Widely published sample GSTINs with valid check characters.
  it.each(['27AAPFU0939F1ZV', '29AAGCB7383J1Z4'])('accepts %s', (g) => expect(gstinProblem(g)).toBeNull());

  it('rejects bad shape, unknown state code and a wrong check character', () => {
    expect(gstinProblem('27AAPFU0939F1Z')).toMatch(/15 characters/);
    expect(gstinProblem('99AAPFU0939F1ZV')).toMatch(/state code/);
    expect(gstinProblem('27AAPFU0939F1ZW')).toMatch(/last character/);
    expect(gstinCheckChar('27AAPFU0939F1Z')).toBe('V');
  });

  it('checks the GSTIN belongs to the business state', () => {
    expect(gstinProblem('27AAPFU0939F1ZV', 'Maharashtra')).toBeNull();
    expect(gstinProblem('27AAPFU0939F1ZV', 'Karnataka')).toMatch(/registered in Maharashtra/);
  });

  it('finds states by name, code or old name', () => {
    expect(findState('tamil nadu')?.code).toBe('33');
    expect(findState('27')?.name).toBe('Maharashtra');
    expect(findState('Orissa')?.name).toBe('Odisha');
    expect(findState('Atlantis')).toBeNull();
  });
});

describe('settings validation', () => {
  const valid = {
    businessName: 'Modern Closet',
    gstin: '27aapfu0939f1zv',
    address: '1 Linking Road, Mumbai',
    state: 'Maharashtra',
    defaultGstPercent: '5',
    pricesIncludeGst: true,
    shippingTaxable: false,
    slabThreshold: '2500',
    slabLowPercent: '5',
    slabHighPercent: '18',
    flatFee: '99',
    freeAbove: '1499',
    expiryMinutes: '30',
    lowStockThreshold: '5',
    alertEmails: '',
    returnWindowDays: '7',
    returnReasons: 'Wrong size\nDefective or damaged\nNot as shown\nChanged my mind',
    refundShipping: false,
    invoicePrefix: 'mc',
  };

  it('accepts valid settings and converts them for storage', () => {
    const parsed = settingsFormSchema.parse(valid);
    const stored = formToSettings(parsed);
    expect(stored).toMatchObject({
      'business.gstin': '27AAPFU0939F1ZV',
      'gst.slabs': [
        { upToPaise: 250_000, rateBps: 500 },
        { upToPaise: null, rateBps: 1800 },
      ],
      'shipping.flatFeePaise': 9_900,
      'shipping.freeAbovePaise': 149_900,
      'invoice.prefix': 'MC',
      'orders.expiryMinutes': 30,
      'inventory.lowStockThreshold': 5,
      'email.alertRecipients': [],
      'returns.windowDays': 7,
      'returns.reasons': [
        { code: 'wrong_size', label: 'Wrong size' },
        { code: 'defective_or_damaged', label: 'Defective or damaged' },
        { code: 'not_as_shown', label: 'Not as shown' },
        { code: 'changed_my_mind', label: 'Changed my mind' },
      ],
      'returns.refundShipping': false,
    });
  });

  it('the defaults round-trip through the form unchanged', () => {
    const form = settingsToForm(DEFAULT_SETTINGS);
    const back = formToSettings(settingsFormSchema.parse({ ...form, businessName: form.businessName || 'X' }));
    for (const [k, v] of Object.entries(back)) expect(v).toEqual(DEFAULT_SETTINGS[k as keyof typeof DEFAULT_SETTINGS]);
  });

  it('empty free-shipping means never free; empty GSTIN is allowed', () => {
    const s = formToSettings(settingsFormSchema.parse({ ...valid, freeAbove: '', gstin: '', state: '' }));
    expect(s['shipping.freeAbovePaise']).toBeNull();
    expect(s['business.gstin']).toBe('');
  });

  it.each([
    ['businessName', { businessName: '' }],
    ['businessName', { businessName: 'x'.repeat(101) }],
    ['gstin', { gstin: '27AAPFU0939F1ZW' }],
    ['gstin', { state: 'Karnataka' }],
    ['state', { gstin: '27AAPFU0939F1ZV', state: '' }],
    ['state', { state: 'Atlantis', gstin: '' }],
    ['defaultGstPercent', { defaultGstPercent: '30' }],
    ['slabLowPercent', { slabLowPercent: 'five' }],
    ['slabThreshold', { slabThreshold: '0' }],
    ['flatFee', { flatFee: '-5' }],
    ['freeAbove', { freeAbove: '0' }],
    ['expiryMinutes', { expiryMinutes: '4' }],
    ['expiryMinutes', { expiryMinutes: '1441' }],
    ['invoicePrefix', { invoicePrefix: 'MC/' }],
    ['invoicePrefix', { invoicePrefix: 'ABCDEFGHIJK' }],
  ])('rejects bad %s', (field, change) => {
    const r = settingsFormSchema.safeParse({ ...valid, ...change });
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.path[0])).toContain(field);
  });
});

describe('CSV reader', () => {
  it('handles quotes, commas and newlines inside quotes, escaped quotes, CRLF and a BOM', () => {
    const text = '﻿a,b,c\r\n"x, y","he said ""hi""","line1\nline2"\r\n\r\n1,2,3\n';
    const { rows, error } = parseCsv(text);
    expect(error).toBeUndefined();
    expect(rows.map((r) => r.cells)).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'he said "hi"', 'line1\nline2'],
      ['1', '2', '3'],
    ]);
    expect(rows.map((r) => r.line)).toEqual([1, 2, 5]); // blank line skipped; the quoted newline counts
  });

  it('reports an unclosed quote with its line', () => {
    expect(parseCsv('a,b\n"open,1\n2,3').error).toMatch(/Line 2/);
  });

  it('keeps empty cells and a last line without a newline', () => {
    expect(parseCsv('a,,c\n,,').rows.map((r) => r.cells)).toEqual([['a', '', 'c']]);
    expect(parseCsv('a,b').rows[0]!.cells).toEqual(['a', 'b']);
  });
});

describe('pincode CSV', () => {
  it('reads the template', () => {
    const { rows, errors } = parsePincodeCsv(PINCODE_CSV_TEMPLATE);
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { line: 2, pincode: '400001', city: 'Mumbai', state: 'Maharashtra', shippingCharge: null, isActive: true },
      { line: 3, pincode: '560001', city: 'Bengaluru', state: 'Karnataka', shippingCharge: 7900, isActive: true },
    ]);
  });

  it('accepts header aliases in any order, state names in any case and old names', () => {
    const { rows, errors } = parsePincodeCsv('State,PIN Code,City,Shipping,Active\norissa,751001,Bhubaneswar,49.5,no\n');
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ pincode: '751001', state: 'Odisha', shippingCharge: 4950, isActive: false });
  });

  it('reports every bad row with its line and keeps the good ones', () => {
    const csv = ['pincode,city,state,shipping_charge,active', '012345,X,Delhi,,', '110001,,Delhi,,', '110002,Delhi,Atlantis,,', '110003,Delhi,Delhi,abc,', '110004,Delhi,Delhi,,maybe', '110005,Delhi,Delhi,,', '110005,Delhi,Delhi,,', `110006,${'x'.repeat(101)},Delhi,,`].join('\n');
    const { rows, errors } = parsePincodeCsv(csv);
    expect(rows.map((r) => r.pincode)).toEqual(['110005']);
    expect(errors.map((e) => e.line)).toEqual([2, 3, 4, 5, 6, 8, 9]);
    const text = errors.map((e) => e.message).join(' | ');
    for (const m of ['6-digit pincode', 'city is missing', 'Atlantis', 'isn’t an amount', 'yes or no', 'already on line 7', 'longer than 100']) expect(text).toContain(m);
  });

  it('needs the header columns', () => {
    expect(parsePincodeCsv('110001,Delhi,Delhi\n').errors[0]!.message).toMatch(/Missing: pincode, city, state/);
    expect(parsePincodeCsv('').errors[0]!.message).toMatch(/empty/);
    expect(parsePincodeCsv('pincode,city,state\n').errors[0]!.message).toMatch(/no rows/);
  });

  it('limits rows and size', () => {
    const many = 'pincode,city,state\n' + Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `${110001 + i},Delhi,Delhi`).join('\n');
    expect(parsePincodeCsv(many).errors[0]!.message).toMatch(/At most 5000 rows/);
    expect(parsePincodeCsv('x'.repeat(1024 * 1024 + 1)).errors[0]!.message).toMatch(/larger than 1 MB/);
  });
});
