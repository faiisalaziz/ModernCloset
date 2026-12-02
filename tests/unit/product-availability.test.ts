import { describe, expect, it } from 'vitest';
import {
  LOW_STOCK_MAX,
  defaultColorId,
  defaultSize,
  displayPrice,
  freeUnits,
  isSoldOut,
  lowStockLabel,
  sizeOptions,
  stockOf,
  toPublicVariants,
} from '../../src/lib/catalog/availability';
import { deliveryWindow, pincodeSchema } from '../../src/lib/shipping/delivery';

const v = (id: string, size: string, colorId: string, stock: number, reservedStock = 0, extra: Partial<{ price: number; mrp: number; isActive: boolean }> = {}) => ({
  id,
  size,
  colorId,
  stock,
  reservedStock,
  price: extra.price ?? 149900,
  mrp: extra.mrp ?? 199900,
  isActive: extra.isActive ?? true,
});

describe('low-stock label', () => {
  it('shows "Only N left" for 1 to 5 free units', () => {
    expect(LOW_STOCK_MAX).toBe(5);
    expect(lowStockLabel(stockOf(1))).toBe('Only 1 left');
    expect(lowStockLabel(stockOf(3))).toBe('Only 3 left');
    expect(lowStockLabel(stockOf(5))).toBe('Only 5 left');
  });

  it('never reveals the number above 5, and says nothing when sold out', () => {
    expect(stockOf(6)).toEqual({ state: 'in' });
    expect(stockOf(500)).toEqual({ state: 'in' });
    expect(lowStockLabel(stockOf(6))).toBeNull();
    expect(stockOf(0)).toEqual({ state: 'out' });
    expect(lowStockLabel(stockOf(0))).toBeNull();
  });

  it('counts only units not reserved by unpaid orders', () => {
    expect(freeUnits({ stock: 8, reservedStock: 5 })).toBe(3);
    expect(freeUnits({ stock: 2, reservedStock: 2 })).toBe(0);
    expect(freeUnits({ stock: 1, reservedStock: 4 })).toBe(0); // never negative
  });
});

describe('public variants', () => {
  it('drops inactive variants and keeps no raw stock numbers', () => {
    const pub = toPublicVariants([v('a', 'M', 'navy', 40), v('b', 'L', 'navy', 3), v('c', 'XL', 'navy', 9, 0, { isActive: false })]);
    expect(pub.map((x) => x.id)).toEqual(['a', 'b']);
    expect(JSON.stringify(pub)).not.toMatch(/"stock":\d|reservedStock|"left":40/);
    expect(pub[0]!.stock).toEqual({ state: 'in' });
    expect(pub[1]!.stock).toEqual({ state: 'low', left: 3 });
  });
});

describe('size options per colour', () => {
  const variants = toPublicVariants([
    v('navy-s', 'S', 'navy', 0),
    v('navy-m', 'M', 'navy', 2),
    v('navy-l', 'L', 'navy', 20),
    v('black-m', 'M', 'black', 10),
  ]);
  const sizes = ['S', 'M', 'L'];

  it('lists every size; sold-out and missing ones are not selectable', () => {
    const navy = sizeOptions(variants, 'navy', sizes);
    expect(navy.map((o) => [o.size, o.available, o.label])).toEqual([
      ['S', false, null],
      ['M', true, 'Only 2 left'],
      ['L', true, null],
    ]);
    const black = sizeOptions(variants, 'black', sizes);
    expect(black.map((o) => [o.size, o.available, o.variant?.id ?? null])).toEqual([
      ['S', false, null], // black doesn't come in S
      ['M', true, 'black-m'],
      ['L', false, null],
    ]);
  });

  it('pre-selects a size only when there is exactly one and it is available (accessories)', () => {
    expect(defaultSize(sizeOptions(variants, 'navy', sizes))).toBeNull();
    const oneSize = toPublicVariants([v('cap', 'One size', 'black', 4)]);
    expect(defaultSize(sizeOptions(oneSize, 'black', ['One size']))).toBe('One size');
    const oneSizeOut = toPublicVariants([v('cap', 'One size', 'black', 0)]);
    expect(defaultSize(sizeOptions(oneSizeOut, 'black', ['One size']))).toBeNull();
  });

  it('starts on the first colour with stock, or the first colour when everything is sold out', () => {
    expect(defaultColorId([{ id: 'red', name: 'Red', hex: '#f00', soldOut: true }, { id: 'navy', name: 'Navy', hex: '#00f', soldOut: false }])).toBe('navy');
    expect(defaultColorId([{ id: 'red', name: 'Red', hex: '#f00', soldOut: true }])).toBe('red');
    expect(defaultColorId([])).toBeNull();
  });

  it('knows when every variant is sold out', () => {
    expect(isSoldOut(variants)).toBe(false);
    expect(isSoldOut(toPublicVariants([v('a', 'M', 'x', 0), v('b', 'L', 'x', 3, 3)]))).toBe(true);
  });
});

describe('displayed price', () => {
  const variants = toPublicVariants([
    v('s', 'S', 'navy', 5, 0, { price: 99900, mrp: 129900 }),
    v('m', 'M', 'navy', 0, 0, { price: 89900, mrp: 129900 }),
    v('l', 'L', 'navy', 5, 0, { price: 109900, mrp: 129900 }),
  ]);

  it('shows "from" the cheapest in-stock price before a size is chosen', () => {
    expect(displayPrice(variants, 'navy', null)).toEqual({ price: 99900, mrp: 129900, from: true });
  });

  it('shows the chosen size’s own price', () => {
    expect(displayPrice(variants, 'navy', 'L')).toEqual({ price: 109900, mrp: 129900, from: false });
  });

  it('still shows a price when everything is sold out', () => {
    const out = toPublicVariants([v('a', 'M', 'x', 0, 0, { price: 50000, mrp: 50000 })]);
    expect(displayPrice(out, 'x', null)).toEqual({ price: 50000, mrp: 50000, from: false });
  });
});

describe('pincode validation', () => {
  it('accepts 6-digit Indian pincodes', () => {
    expect(pincodeSchema.safeParse('110001').success).toBe(true);
    expect(pincodeSchema.safeParse(' 560034 ').data).toBe('560034');
  });

  it('rejects anything else', () => {
    for (const bad of ['', '12345', '1234567', '012345', '11000a', '110 001', '١١٠٠٠١', '110001; drop']) {
      expect(pincodeSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('builds the delivery window from today in India time', () => {
    const now = new Date('2026-12-02T20:00:00Z'); // 3 Dec, 01:30 in India
    expect(deliveryWindow(now, 3, 7)).toEqual({ from: 'Sun, 6 Dec', to: 'Thu, 10 Dec' });
    expect(deliveryWindow(now, 7, 3)).toEqual({ from: 'Sun, 6 Dec', to: 'Thu, 10 Dec' }); // swapped settings
  });
});
