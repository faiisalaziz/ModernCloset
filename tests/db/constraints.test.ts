import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/db';

// These tests run against the dev database and check that the database itself
// refuses bad data, even if application code has a bug.
// Every row is tagged with a random suffix and removed afterwards.

const tag = randomUUID().slice(0, 8);
let categoryId = '';
let colorId = '';
let productId = '';

function variantData(overrides: Record<string, unknown> = {}) {
  return {
    productId,
    colorId,
    sku: `TEST-${tag}-${randomUUID().slice(0, 6)}`,
    size: `M-${randomUUID().slice(0, 4)}`,
    mrp: 199_900,
    price: 149_900,
    stock: 5,
    ...overrides,
  };
}

beforeAll(async () => {
  const category = await db.category.create({ data: { name: `Test ${tag}`, slug: `test-${tag}` } });
  const color = await db.color.create({ data: { name: `Test colour ${tag}`, hex: '#000000' } });
  const product = await db.product.create({
    data: { name: `Test tee ${tag}`, slug: `test-tee-${tag}`, categoryId: category.id },
  });
  categoryId = category.id;
  colorId = color.id;
  productId = product.id;
});

afterAll(async () => {
  await db.product.deleteMany({ where: { id: productId } }); // cascades to variants and images
  await db.color.deleteMany({ where: { id: colorId } });
  await db.category.deleteMany({ where: { id: categoryId } });
  await db.$disconnect();
});

describe('ProductVariant constraints', () => {
  it('accepts a valid variant', async () => {
    const v = await db.productVariant.create({ data: variantData() });
    expect(v.stock).toBe(5);
    expect(v.reservedStock).toBe(0);
  });

  // Negative stock breaks two rules at once (stock >= 0 and reservedStock <= stock);
  // Postgres reports whichever it checks first.
  const NEGATIVE_STOCK = /ProductVariant_(stock_nonnegative|reserved_lte_stock)/;

  it('rejects negative stock', async () => {
    await expect(db.productVariant.create({ data: variantData({ stock: -1 }) })).rejects.toThrow(NEGATIVE_STOCK);
  });

  it('rejects an update that would take stock below zero', async () => {
    const v = await db.productVariant.create({ data: variantData({ stock: 1 }) });
    await expect(
      db.productVariant.update({ where: { id: v.id }, data: { stock: { decrement: 2 } } }),
    ).rejects.toThrow(NEGATIVE_STOCK);
    const after = await db.productVariant.findUniqueOrThrow({ where: { id: v.id } });
    expect(after.stock).toBe(1);
  });

  it('rejects negative reservedStock', async () => {
    await expect(
      db.productVariant.create({ data: variantData({ reservedStock: -1 }) }),
    ).rejects.toThrow(/ProductVariant_reserved_nonnegative/);
  });

  it('rejects reserving more than is in stock', async () => {
    await expect(
      db.productVariant.create({ data: variantData({ stock: 2, reservedStock: 3 }) }),
    ).rejects.toThrow(/ProductVariant_reserved_lte_stock/);
  });

  it('rejects a price above MRP', async () => {
    await expect(
      db.productVariant.create({ data: variantData({ mrp: 100_000, price: 100_001 }) }),
    ).rejects.toThrow(/ProductVariant_price_lte_mrp/);
  });

  it('rejects a zero price', async () => {
    await expect(db.productVariant.create({ data: variantData({ price: 0 }) })).rejects.toThrow(
      /ProductVariant_price_positive/,
    );
  });

  it('rejects a duplicate size + colour for the same product', async () => {
    const size = `L-${tag}`;
    await db.productVariant.create({ data: variantData({ size }) });
    await expect(db.productVariant.create({ data: variantData({ size }) })).rejects.toThrow();
  });
});

describe('Order and payment records cannot be deleted', () => {
  it('blocks deleting a variant that appears on an order', async () => {
    const v = await db.productVariant.create({ data: variantData() });
    const address = { fullName: 'Test', line1: '1 Test Road', city: 'Mumbai', state: 'MH', pincode: '400001' };
    const order = await db.order.create({
      data: {
        orderNumber: `TEST-${tag}`,
        email: `test-${tag}@example.com`,
        phone: '9999999999',
        subtotal: 149_900,
        grandTotal: 149_900,
        shippingAddress: address,
        billingAddress: address,
        items: {
          create: {
            variantId: v.id,
            productName: 'Test tee',
            sku: v.sku,
            size: v.size,
            colorName: 'Test',
            unitPrice: 149_900,
            quantity: 1,
            lineTotal: 149_900,
            gstRate: 500,
            gstAmount: 7_138,
            cgstAmount: 3_569,
            sgstAmount: 3_569,
          },
        },
        payments: { create: { amount: 149_900 } },
      },
    });

    await expect(db.productVariant.delete({ where: { id: v.id } })).rejects.toThrow();
    await expect(db.order.delete({ where: { id: order.id } })).rejects.toThrow();

    // Clean up in dependency order (tests only; the app never deletes orders).
    await db.payment.deleteMany({ where: { orderId: order.id } });
    await db.orderItem.deleteMany({ where: { orderId: order.id } });
    await db.order.delete({ where: { id: order.id } });
  });
});
