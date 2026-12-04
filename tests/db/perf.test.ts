import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/lib/db';
import { cleanup, createUser } from '../auth/helpers';

// Performance work: the server-rendered bag (peekCart) shows exactly what the cart API shows and never
// writes cookies or merges; the order indexes the admin and account lists rely on exist.

vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (fn: () => unknown) => fn }));

const { addItem, getCart, peekCart } = await import('../../src/server/cart/cart');

const RUN = randomUUID().slice(0, 8);
const tag = `perf-${RUN}`;
let categoryId = '';
let colorId = '';
let variantId = '';

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `Perf ${RUN}`, slug: `${tag}-cat` } })).id;
  colorId = (await db.color.create({ data: { name: `PerfBlack${RUN}`, hex: '#111111' } })).id;
  const p = await db.product.create({
    data: {
      name: 'Perf Tee',
      slug: `${tag}-tee`,
      categoryId,
      status: 'PUBLISHED',
      sizeGuideNote: 'x',
      hsnCode: '6109',
      variants: { create: { sku: `${tag}-TEE-M`.toUpperCase(), size: 'M', colorId, price: 99_900, mrp: 129_900, stock: 5 } },
    },
    include: { variants: true },
  });
  variantId = p.variants[0]!.id;
});

afterAll(async () => {
  const carts = await db.cartItem.findMany({ where: { variantId }, select: { cartId: true } });
  await db.cartItem.deleteMany({ where: { variantId } });
  await db.cart.deleteMany({ where: { id: { in: carts.map((c) => c.cartId) } } });
  await db.productVariant.deleteMany({ where: { id: variantId } });
  await db.product.deleteMany({ where: { slug: { startsWith: 'perf-' } } });
  await db.category.deleteMany({ where: { slug: { startsWith: 'perf-' } } });
  await db.color.deleteMany({ where: { name: { startsWith: 'PerfBlack' } } });
  await cleanup();
});

describe('server-rendered bag (peekCart)', () => {
  it('shows the same bag, prices and totals as the cart API', async () => {
    const added = await addItem({ userId: null, token: null }, { variantId, quantity: 2 });
    expect(added.ok).toBe(true);
    const token = added.cookie.set!;
    const viaApi = await getCart({ userId: null, token });
    const viaPage = await peekCart({ userId: null, token });
    expect(viaPage).toEqual(viaApi.ok ? viaApi.cart : null);
    expect(viaPage?.lines).toHaveLength(1);
    expect(viaPage?.subtotal).toBe(199_800);
  });

  it('is empty (not null) for a visitor with no bag, so checkout can say "empty" at once', async () => {
    const view = await peekCart({ userId: null, token: null });
    expect(view?.lines).toEqual([]);
  });

  it('leaves a pending guest-bag merge to the browser and changes nothing', async () => {
    const user = await createUser({ verified: true });
    const guest = await addItem({ userId: null, token: null }, { variantId, quantity: 1 });
    const token = guest.cookie.set!;
    const before = await db.cart.count({ where: { userId: user.id } });
    expect(await peekCart({ userId: user.id, token })).toBeNull();
    expect(await db.cart.count({ where: { userId: user.id } })).toBe(before); // nothing merged or created
  });
});

describe('indexes', () => {
  it('order lists use dedicated indexes (admin newest first, by status, account history)', async () => {
    const rows = await db.$queryRaw<{ indexname: string; indexdef: string }[]>`SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'Order'`;
    const names = rows.map((r) => r.indexname);
    expect(names).toEqual(expect.arrayContaining(['Order_placedAt_id_idx', 'Order_status_placedAt_idx', 'Order_userId_placedAt_idx']));
  });
});
