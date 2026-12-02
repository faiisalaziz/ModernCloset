import { describe, expect, it } from 'vitest';
import { buildCartView, maxAllowed, plannedAdjustments, shippingFor, type CartRow, type CartRules } from '../../src/server/cart/view';

const now = new Date('2026-12-02T10:00:00Z');
const rules: CartRules = {
  now,
  visibleCategoryIds: new Set(['cat']),
  maxQtyPerItem: 5,
  flatShippingFee: 9900,
  freeShippingFrom: 149900,
  pricesIncludeGst: true,
};

let n = 0;
function row(over: { quantity?: number; priceSeen?: number; adjustedFrom?: number | null; price?: number; stock?: number; reserved?: number; isActive?: boolean; status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; launchAt?: Date | null; categoryId?: string } = {}): CartRow {
  n++;
  const price = over.price ?? 49900;
  return {
    id: `line${n}`,
    quantity: over.quantity ?? 1,
    priceSeen: over.priceSeen ?? price,
    adjustedFrom: over.adjustedFrom ?? null,
    variant: {
      id: `v${n}`,
      size: 'M',
      price,
      mrp: 59900,
      stock: over.stock ?? 20,
      reservedStock: over.reserved ?? 0,
      isActive: over.isActive ?? true,
      colorId: 'navy',
      color: { name: 'Navy' },
      product: {
        name: `Tee ${n}`,
        slug: `tee-${n}`,
        status: over.status ?? 'PUBLISHED',
        launchAt: over.launchAt ?? null,
        categoryId: over.categoryId ?? 'cat',
        images: [{ url: 'https://res.cloudinary.com/demo/image/upload/a.jpg', alt: null, colorId: null }],
      },
    },
  };
}

describe('cart totals (always from current prices)', () => {
  it('prices lines from the variant, never from what was seen or sent', () => {
    const v = buildCartView([row({ quantity: 2, price: 49900, priceSeen: 100 })], rules);
    expect(v.lines[0]).toMatchObject({ unitPrice: 49900, lineTotal: 99800 });
    expect(v.subtotal).toBe(99800);
  });

  it('adds flat shipping below the threshold and says how much more for free shipping', () => {
    const v = buildCartView([row({ quantity: 2, price: 59900 })], rules); // ₹1,198
    expect([v.subtotal, v.shipping, v.total, v.amountToFreeShipping]).toEqual([119800, 9900, 129700, 30100]);
  });

  it('ships free at or above the threshold', () => {
    const v = buildCartView([row({ quantity: 3, price: 49967 })], rules); // exactly ₹1,499.01
    expect(v.shipping).toBe(0);
    expect(v.amountToFreeShipping).toBe(0);
    expect(shippingFor(149900, 9900, 149900)).toBe(0);
    expect(shippingFor(149899, 9900, 149900)).toBe(9900);
  });

  it('charges nothing for an empty cart and always charges when free shipping is off', () => {
    expect(shippingFor(0, 9900, 149900)).toBe(0);
    expect(shippingFor(999999, 9900, null)).toBe(9900);
    const v = buildCartView([], rules);
    expect([v.total, v.canCheckout, v.itemCount]).toEqual([0, false, 0]);
  });

  it('counts every unit for the header badge', () => {
    expect(buildCartView([row({ quantity: 2 }), row({ quantity: 3 })], rules).itemCount).toBe(5);
  });
});

describe('flagged lines', () => {
  it('flags unpublished, archived, inactive, future and hidden-category items and leaves them out of totals', () => {
    const lines = [
      row({ status: 'DRAFT' }),
      row({ status: 'ARCHIVED' }),
      row({ isActive: false }),
      row({ launchAt: new Date(now.getTime() + 60_000) }),
      row({ categoryId: 'switched-off' }),
    ];
    const v = buildCartView(lines, rules);
    expect(v.lines.map((l) => l.status)).toEqual(Array(5).fill('unavailable'));
    expect(v.subtotal).toBe(0);
    expect(v.canCheckout).toBe(false);
    expect(v.problems[0]).toMatch(/5 items are no longer available/);
    expect(v.lines[0]!.message).toMatch(/no longer available/);
  });

  it('flags sold-out lines (including stock held by unpaid orders)', () => {
    const v = buildCartView([row({ stock: 3, reserved: 3 }), row()], rules);
    expect(v.lines[0]).toMatchObject({ status: 'soldOut', lineTotal: 0, maxQuantity: 0 });
    expect(v.subtotal).toBe(49900);
    expect(v.canCheckout).toBe(false);
  });

  it('flags a price change and blocks checkout until acknowledged', () => {
    const v = buildCartView([row({ price: 54900, priceSeen: 49900 })], rules);
    expect(v.lines[0]!.priceChange).toEqual({ from: 49900, to: 54900 });
    expect(v.lines[0]!.message).toMatch(/went up from ₹499 to ₹549/);
    expect(v.subtotal).toBe(54900); // the new price is used
    expect([v.canCheckout, v.needsAcknowledgement]).toEqual([false, true]);
    expect(buildCartView([row({ price: 44900, priceSeen: 49900 })], rules).lines[0]!.message).toMatch(/dropped/);
  });

  it('explains a lowered quantity', () => {
    const v = buildCartView([row({ quantity: 2, adjustedFrom: 4, stock: 2 })], rules);
    expect(v.lines[0]!.message).toBe('Only 2 left, so we changed the quantity from 4 to 2.');
    expect([v.canCheckout, v.needsAcknowledgement]).toEqual([false, true]);
  });

  it('lets a clean cart check out', () => {
    expect(buildCartView([row(), row({ quantity: 2 })], rules)).toMatchObject({ canCheckout: true, problems: [], needsAcknowledgement: false });
  });
});

describe('quantity limits', () => {
  it('caps at free stock and the per-item limit', () => {
    expect(maxAllowed({ stock: 20, reservedStock: 0 }, 5)).toBe(5);
    expect(maxAllowed({ stock: 4, reservedStock: 1 }, 5)).toBe(3);
    expect(maxAllowed({ stock: 1, reservedStock: 3 }, 5)).toBe(0);
  });

  it('plans to lower lines that stock no longer covers, but not unbuyable ones', () => {
    const a = row({ quantity: 4, stock: 2 });
    const b = row({ quantity: 7, stock: 50 }); // above the per-item limit
    const c = row({ quantity: 3, stock: 0 }); // sold out: shopper removes it
    const d = row({ quantity: 3, status: 'DRAFT', stock: 1 });
    const e = row({ quantity: 2, stock: 10 });
    expect(plannedAdjustments([a, b, c, d, e], rules)).toEqual([
      { id: a.id, from: 4, to: 2 },
      { id: b.id, from: 7, to: 5 },
    ]);
  });

  it('shows "only N left" only for 5 or fewer', () => {
    const v = buildCartView([row({ stock: 3 }), row({ stock: 9 })], rules);
    expect(v.lines.map((l) => l.lowStock)).toEqual([3, null]);
  });
});
