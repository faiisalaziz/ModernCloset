import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { db } from '../../src/lib/db';
import { checkPincode } from '../../src/server/shipping/pincode-check';
import { requestBackInStock } from '../../src/server/shop/back-in-stock';
import { isVisibleToShoppers, productJsonLd, queryProductPage } from '../../src/server/shop/product';
import { loadShopCategories } from '../../src/server/shop/visibility';
import { queryCardsBySlugs } from '../../src/server/shop/listing';
import { GET as pincodeGET } from '../../src/app/api/shipping/pincode/route';

// Product page rules against a real database: what the page exposes, who may see it,
// the pincode API and back-in-stock requests.

const RUN = Math.random().toString(36).slice(2, 8);
const slug = (s: string) => `pdp-${RUN}-${s}`;
const pins = { ok: `9${RUN.replace(/\D/g, '').padEnd(5, '1').slice(0, 5)}`, off: '' };
let categoryId = '';
let offCategoryId = '';
let navy = '';
let black = '';
let sku = 0;

async function product(name: string, variants: { size: string; color: string; stock: number; reserved?: number; price?: number }[], extra: { status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; launchAt?: Date; categoryId?: string } = {}) {
  return db.product.create({
    data: {
      name,
      slug: slug(name.toLowerCase().replace(/\W+/g, '-')),
      categoryId: extra.categoryId ?? categoryId,
      status: extra.status ?? 'PUBLISHED',
      launchAt: extra.launchAt,
      sizeGuideNote: 'Fits true to size',
      images: { create: [{ url: 'https://res.cloudinary.com/demo/image/upload/a.jpg', position: 0, colorId: null }] },
      variants: {
        create: variants.map((v) => ({
          sku: `PDP-${RUN}-${++sku}`,
          size: v.size,
          colorId: v.color,
          price: v.price ?? 199900,
          mrp: 249900,
          stock: v.stock,
          reservedStock: v.reserved ?? 0,
        })),
      },
    },
    include: { variants: true },
  });
}

let jacket: Awaited<ReturnType<typeof product>>;

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `PDP ${RUN}`, slug: slug('cat') } })).id;
  offCategoryId = (await db.category.create({ data: { name: `PDP off ${RUN}`, slug: slug('off'), isActive: false } })).id;
  navy = (await db.color.create({ data: { name: `PdpNavy${RUN}`, hex: '#1f2a44' } })).id;
  black = (await db.color.create({ data: { name: `PdpBlack${RUN}`, hex: '#000' } })).id;
  jacket = await product('Field Jacket', [
    { size: 'M', color: navy, stock: 40 },
    { size: 'L', color: navy, stock: 4, reserved: 1 },
    { size: 'XL', color: navy, stock: 2, reserved: 2 },
    { size: 'M', color: black, stock: 0 },
  ]);
  await product('Draft Tee', [{ size: 'M', color: navy, stock: 3 }], { status: 'DRAFT' });
  await product('Archived Tee', [{ size: 'M', color: navy, stock: 3 }], { status: 'ARCHIVED' });
  await product('Future Tee', [{ size: 'M', color: navy, stock: 3 }], { launchAt: new Date(Date.now() + 86_400_000) });
  await product('Hidden Category Tee', [{ size: 'M', color: navy, stock: 3 }], { categoryId: offCategoryId });
  await db.serviceablePincode.create({ data: { pincode: pins.ok, city: `City${RUN}`, state: 'Karnataka', shippingCharge: 4900 } });
  pins.off = `8${pins.ok.slice(1)}`;
  await db.serviceablePincode.create({ data: { pincode: pins.off, city: `City${RUN}`, state: 'Karnataka', isActive: false } });
});

afterAll(async () => {
  await db.backInStockRequest.deleteMany({ where: { email: { endsWith: `@pdp-${RUN}.example.com` } } });
  await db.product.deleteMany({ where: { slug: { startsWith: `pdp-${RUN}` } } });
  await db.category.deleteMany({ where: { slug: { startsWith: `pdp-${RUN}` } } });
  await db.color.deleteMany({ where: { name: { endsWith: RUN } } });
  await db.serviceablePincode.deleteMany({ where: { city: `City${RUN}` } });
  await db.rateLimit.deleteMany({ where: { key: { contains: RUN } } });
  await db.$disconnect();
});

describe('product page data', () => {
  it('never exposes exact stock above 5, only states', async () => {
    const p = (await queryProductPage(jacket.slug))!;
    const bySize = Object.fromEntries(p.variants.filter((v) => v.colorId === navy).map((v) => [v.size, v.stock]));
    expect(bySize).toEqual({ M: { state: 'in' }, L: { state: 'low', left: 3 }, XL: { state: 'out' } });
    const json = JSON.stringify(p);
    expect(json).not.toMatch(/"stock":\s*\d|reservedStock|"sku"|"left":\s*(4|40)/);
  });

  it('lists colours with a sold-out flag and sizes in order', async () => {
    const p = (await queryProductPage(jacket.slug))!;
    expect(p.colors.map((c) => [c.name, c.soldOut])).toEqual([
      [`PdpNavy${RUN}`, false],
      [`PdpBlack${RUN}`, true],
    ]);
    expect(p.sizes).toEqual(['M', 'L', 'XL']);
  });

  it('only shows PUBLISHED, launched products in active categories (others are 404 for shoppers)', async () => {
    const cats = await loadShopCategories();
    const visible = async (name: string) => isVisibleToShoppers((await queryProductPage(slug(name)))!, cats);
    expect(await visible('field-jacket')).toBe(true);
    expect(await visible('draft-tee')).toBe(false);
    expect(await visible('archived-tee')).toBe(false);
    expect(await visible('future-tee')).toBe(false);
    expect(await visible('hidden-category-tee')).toBe(false);
    expect(await queryProductPage(slug('does-not-exist'))).toBeNull();
  });

  it('recently-viewed cards skip hidden products', async () => {
    const cats = (await loadShopCategories()).map((c) => c.id);
    const cards = await queryCardsBySlugs([slug('draft-tee'), jacket.slug, slug('future-tee')], cats);
    expect(cards.map((c) => c.name)).toEqual(['Field Jacket']);
  });

  it('builds Product structured data with INR prices and availability', async () => {
    const p = (await queryProductPage(jacket.slug))!;
    const ld = productJsonLd(p, 'https://example.com/product/x');
    expect(ld).toMatchObject({ '@type': 'Product', name: 'Field Jacket', offers: { '@type': 'Offer', priceCurrency: 'INR', price: '1999.00', availability: 'https://schema.org/InStock' } });
  });
});

describe('pincode check', () => {
  it('rejects invalid pincodes without touching the database rules', async () => {
    expect(await checkPincode('12345')).toEqual({ ok: false, error: 'Enter a valid 6-digit pincode.' });
    expect(await checkPincode('012345')).toMatchObject({ ok: false });
    expect(await checkPincode(undefined)).toMatchObject({ ok: false });
  });

  it('says not serviceable for unknown or switched-off pincodes', async () => {
    expect(await checkPincode('999999')).toEqual({ ok: true, serviceable: false, pincode: '999999' });
    expect(await checkPincode(pins.off)).toEqual({ ok: true, serviceable: false, pincode: pins.off });
  });

  it('gives a delivery window and the pincode’s own shipping charge', async () => {
    const r = await checkPincode(pins.ok, new Date('2026-12-02T06:00:00Z'));
    expect(r).toMatchObject({ ok: true, serviceable: true, city: `City${RUN}`, state: 'Karnataka', shippingFee: 4900, from: 'Sat, 5 Dec', to: 'Wed, 9 Dec' });
  });

  it('API: 400 for bad input, 200 with the result otherwise', async () => {
    const call = (code: string) =>
      pincodeGET(new NextRequest(`http://localhost/api/shipping/pincode?code=${encodeURIComponent(code)}`, { headers: { 'x-forwarded-for': `pdp-${RUN}` } }));
    const bad = await call('abc');
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ ok: false });
    const good = await call(pins.ok);
    expect(good.status).toBe(200);
    expect(await good.json()).toMatchObject({ ok: true, serviceable: true });
  });

  it('API: rate-limits one IP', async () => {
    const ip = `pdp-burst-${RUN}`;
    let last = 200;
    for (let i = 0; i < 61; i++) {
      const res = await pincodeGET(new NextRequest('http://localhost/api/shipping/pincode?code=999999', { headers: { 'x-forwarded-for': ip } }));
      last = res.status;
    }
    expect(last).toBe(429);
  });
});

describe('back in stock requests', () => {
  const email = (l: string) => `${l}@pdp-${RUN}.example.com`;
  const ctx = () => ({ ip: `pdp-${RUN}-${Math.random()}` });
  const variant = (size: string, color: string) => jacket.variants.find((v) => v.size === size && v.colorId === color)!.id;

  it('saves a request for a sold-out size, once per email', async () => {
    const id = variant('M', black);
    expect(await requestBackInStock({ variantId: id, email: email('Ann') }, ctx())).toMatchObject({ ok: true });
    expect(await requestBackInStock({ variantId: id, email: email('ann') }, ctx())).toMatchObject({ ok: true });
    const rows = await db.backInStockRequest.findMany({ where: { variantId: id } });
    expect(rows.map((r) => r.email)).toEqual([email('ann')]);
  });

  it('counts reserved stock as sold out', async () => {
    expect(await requestBackInStock({ variantId: variant('XL', navy), email: email('bob') }, ctx())).toMatchObject({ ok: true });
  });

  it('re-arms a request that was already sent', async () => {
    const id = variant('M', black);
    await db.backInStockRequest.updateMany({ where: { variantId: id }, data: { notifiedAt: new Date() } });
    await requestBackInStock({ variantId: id, email: email('ann') }, ctx());
    expect((await db.backInStockRequest.findFirstOrThrow({ where: { variantId: id } })).notifiedAt).toBeNull();
  });

  it('refuses sizes that are in stock, hidden products and bad input', async () => {
    expect(await requestBackInStock({ variantId: variant('M', navy), email: email('c') }, ctx())).toMatchObject({ ok: false, error: expect.stringMatching(/in stock/) });
    const draft = await db.product.findFirstOrThrow({ where: { slug: slug('draft-tee') }, include: { variants: true } });
    await db.productVariant.update({ where: { id: draft.variants[0]!.id }, data: { stock: 0 } });
    expect(await requestBackInStock({ variantId: draft.variants[0]!.id, email: email('d') }, ctx())).toMatchObject({ ok: false });
    expect(await requestBackInStock({ variantId: 'nope', email: email('e') }, ctx())).toMatchObject({ ok: false });
    expect(await requestBackInStock({ variantId: variant('M', black), email: 'not-an-email' }, ctx())).toEqual({ ok: false, error: 'Enter a valid email address.' });
    expect(await db.backInStockRequest.count({ where: { email: { in: [email('c'), email('d'), email('e')] } } })).toBe(0);
  });

  it('rate-limits one email', async () => {
    const id = variant('M', black);
    let last: { ok: boolean } = { ok: true };
    for (let i = 0; i < 11; i++) last = await requestBackInStock({ variantId: id, email: email('spam') }, ctx());
    expect(last).toMatchObject({ ok: false, error: expect.stringMatching(/Too many/) });
  });
});
