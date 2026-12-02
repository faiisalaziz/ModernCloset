import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/db';
import { parseShopQuery } from '../../src/lib/shop/query';
import { loadCards, queryShopFacets, queryShopListing, querySuggestions } from '../../src/server/shop/listing';
import { loadShopCategories, subtreeIds } from '../../src/server/shop/visibility';

// Storefront rules against a real database: what shoppers can see, filters and search.
// Everything here lives in this run's own categories, so other tests' products don't interfere.

const RUN = Math.random().toString(36).slice(2, 8);
const slug = (s: string) => `shop-${RUN}-${s}`;
const cat: Record<string, string> = {};
const color: Record<string, string> = {};
let sku = 0;

type Variant = { size: string; color: 'navy' | 'black'; price: number; mrp?: number; stock?: number; reserved?: number; active?: boolean };

async function product(
  name: string,
  category: string,
  variants: Variant[],
  extra: { status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; launchAt?: Date | null; tags?: ('NEW' | 'BESTSELLER' | 'LIMITED')[]; createdAt?: Date } = {},
) {
  return db.product.create({
    data: {
      name,
      slug: slug(name.toLowerCase().replace(/\W+/g, '-')),
      categoryId: cat[category]!,
      status: extra.status ?? 'PUBLISHED',
      launchAt: extra.launchAt ?? null,
      tags: extra.tags ?? [],
      createdAt: extra.createdAt,
      sizeGuideNote: 'One size',
      variants: {
        create: variants.map((v) => ({
          sku: `SHOP-${RUN}-${++sku}`,
          size: v.size,
          colorId: color[v.color]!,
          price: v.price,
          mrp: v.mrp ?? v.price,
          stock: v.stock ?? 5,
          reservedStock: v.reserved ?? 0,
          isActive: v.active ?? true,
        })),
      },
    },
  });
}

let visibleIds: string[] = [];
const query = (raw: Record<string, string | string[]> = {}, search = false) => parseShopQuery(raw, { search });
const names = async (raw: Record<string, string | string[]> = {}, search = false) =>
  (await queryShopListing({ query: query(raw, search), categoryIds: visibleIds })).products.map((p) => p.name);

beforeAll(async () => {
  const mk = async (key: string, name: string, parentId: string | null = null, isActive = true) =>
    (cat[key] = (await db.category.create({ data: { name, slug: slug(key), parentId, isActive } })).id);
  await mk('outer', `Outerwear ${RUN}`);
  await mk('jackets', `Jackets ${RUN}`, cat.outer!);
  await mk('tees', `Tees ${RUN}`);
  await mk('off', `Switched off ${RUN}`, null, false);
  await mk('underOff', `Under switched off ${RUN}`, cat.off!);

  color.navy = (await db.color.create({ data: { name: `Navy${RUN}`, hex: '#1f2a44' } })).id;
  color.black = (await db.color.create({ data: { name: `Black${RUN}`, hex: '#000000' } })).id;

  const day = 86_400_000;
  await product('Puffer Jacket', 'jackets', [
    { size: 'M', color: 'navy', price: 500000, mrp: 650000 },
    { size: 'L', color: 'black', price: 450000, stock: 0 },
  ], { tags: ['NEW'], createdAt: new Date(Date.now() - 3 * day) });
  await product('Quilted Gilet', 'jackets', [{ size: 'M', color: 'black', price: 300000 }], { createdAt: new Date(Date.now() - 2 * day) });
  await product('Heavyweight Tee', 'tees', [
    { size: 'M', color: 'black', price: 80000 },
    { size: 'S', color: 'navy', price: 90000 },
  ], { tags: ['BESTSELLER'], createdAt: new Date(Date.now() - 1 * day) });
  await product('Sold Out Tee', 'tees', [{ size: 'M', color: 'navy', price: 70000, stock: 3, reserved: 3 }], { createdAt: new Date(Date.now() - 3_600_000) });
  await product('Launched Tee', 'tees', [{ size: 'M', color: 'navy', price: 60000 }], { launchAt: new Date(Date.now() - 60_000), createdAt: new Date(Date.now() - 30 * day) });

  // Must never be shown:
  await product('Draft Jacket', 'jackets', [{ size: 'M', color: 'navy', price: 100000 }], { status: 'DRAFT' });
  await product('Archived Jacket', 'jackets', [{ size: 'M', color: 'navy', price: 100000 }], { status: 'ARCHIVED' });
  await product('Future Jacket', 'jackets', [{ size: 'M', color: 'navy', price: 100000 }], { launchAt: new Date(Date.now() + day) });
  await product('Hidden Category Jacket', 'off', [{ size: 'M', color: 'navy', price: 100000 }]);
  await product('Hidden Parent Jacket', 'underOff', [{ size: 'M', color: 'navy', price: 100000 }]);
  await product('Inactive Variant Jacket', 'jackets', [{ size: 'M', color: 'navy', price: 100000, active: false }]);

  const shopCats = await loadShopCategories();
  visibleIds = shopCats.filter((c) => c.slug.startsWith(`shop-${RUN}`)).map((c) => c.id);
});

afterAll(async () => {
  await db.product.deleteMany({ where: { slug: { startsWith: `shop-${RUN}` } } });
  await db.category.deleteMany({ where: { slug: { in: [slug('jackets'), slug('underOff')] } } });
  await db.category.deleteMany({ where: { slug: { startsWith: `shop-${RUN}` } } });
  await db.color.deleteMany({ where: { name: { endsWith: RUN } } });
  await db.$disconnect();
});

describe('hidden products and categories', () => {
  it('lists only active categories whose parents are active', async () => {
    const cats = (await loadShopCategories()).filter((c) => c.slug.startsWith(`shop-${RUN}`));
    // Tree order (parent, then its children); the switched-off category and its child are left out.
    expect(cats.map((c) => c.slug)).toEqual([slug('outer'), slug('jackets'), slug('tees')]);
    const jackets = cats.find((c) => c.slug === slug('jackets'))!;
    expect(jackets.depth).toBe(2);
    expect(jackets.path.map((p) => p.slug)).toEqual([slug('outer'), slug('jackets')]);
  });

  it('shows only published, launched products in visible categories', async () => {
    const shown = await names();
    expect(shown.sort()).toEqual(['Heavyweight Tee', 'Launched Tee', 'Puffer Jacket', 'Quilted Gilet', 'Sold Out Tee']);
  });

  it('never shows DRAFT, ARCHIVED or future products, even when their category is asked for directly', async () => {
    const everyCategory = Object.values(cat);
    const { products } = await queryShopListing({ query: query(), categoryIds: everyCategory });
    const shown = products.map((p) => p.name);
    for (const hidden of ['Draft Jacket', 'Archived Jacket', 'Future Jacket', 'Inactive Variant Jacket']) expect(shown).not.toContain(hidden);
  });

  it('hides them from search and suggestions too', async () => {
    expect(await names({ q: 'draft jacket' }, true)).not.toContain('Draft Jacket');
    expect(await names({ q: 'archived' }, true)).toEqual([]);
    expect(await names({ q: 'future' }, true)).toEqual([]);
    const suggestions = await querySuggestions('jacket', visibleIds);
    expect(suggestions.map((s) => s.name)).not.toEqual(expect.arrayContaining(['Draft Jacket']));
    expect(suggestions.every((s) => !/Draft|Archived|Future|Hidden/.test(s.name))).toBe(true);
  });

  it('re-checks visibility when loading card details', async () => {
    const draft = await db.product.findFirstOrThrow({ where: { slug: slug('draft-jacket') } });
    const cards = await loadCards([{ id: draft.id, price: 1, mrp: 1 }], new Date(), Object.values(cat));
    expect(cards).toEqual([]);
  });

  it('includes subcategories when browsing a parent category', async () => {
    const cats = await loadShopCategories();
    const ids = subtreeIds(cats, cat.outer!);
    const { products } = await queryShopListing({ query: query(), categoryIds: ids });
    expect(products.map((p) => p.name).sort()).toEqual(['Puffer Jacket', 'Quilted Gilet']);
  });

  it('only offers sizes and colours from visible products', async () => {
    const facets = await queryShopFacets([cat.jackets!]);
    expect(facets.sizes).toEqual(['M', 'L']);
    expect(facets.colors.map((c) => c.name).sort()).toEqual([`Black${RUN}`, `Navy${RUN}`]);
  });
});

describe('filters and sort', () => {
  it('matches size, colour and price on the same variant', async () => {
    // Puffer has M/Navy and L/Black, not L/Navy.
    expect(await names({ size: 'L', color: `navy${RUN}` })).toEqual([]);
    expect(await names({ size: 'M', color: `navy${RUN}` })).toEqual(expect.arrayContaining(['Puffer Jacket', 'Launched Tee', 'Sold Out Tee']));
    expect(await names({ size: 'L' })).toEqual(['Puffer Jacket']);
  });

  it('filters by price range in rupees and shows the cheapest matching price', async () => {
    const { products } = await queryShopListing({ query: query({ min: '4000', max: '5500' }), categoryIds: visibleIds });
    expect(products.map((p) => [p.name, p.price])).toEqual([['Puffer Jacket', 450000]]);
    const navyOnly = await queryShopListing({ query: query({ color: `navy${RUN}`, max: '6000' }), categoryIds: visibleIds });
    const puffer = navyOnly.products.find((p) => p.name === 'Puffer Jacket')!;
    expect([puffer.price, puffer.mrp]).toEqual([500000, 650000]);
  });

  it('"in stock only" ignores variants whose stock is all reserved', async () => {
    const shown = await names({ instock: '1' });
    expect(shown).not.toContain('Sold Out Tee');
    expect(await names({ instock: '1', size: 'L' })).toEqual([]); // the L variant has no stock
  });

  it('filters by tags', async () => {
    expect(await names({ tag: 'new' })).toEqual(['Puffer Jacket']);
    expect((await names({ tag: ['new', 'bestseller'] })).sort()).toEqual(['Heavyweight Tee', 'Puffer Jacket']);
  });

  it('marks a product sold out when no active variant has free stock', async () => {
    const { products } = await queryShopListing({ query: query(), categoryIds: visibleIds });
    expect(products.find((p) => p.name === 'Sold Out Tee')!.soldOut).toBe(true);
    expect(products.find((p) => p.name === 'Puffer Jacket')!.soldOut).toBe(false);
  });

  it('sorts by newest (launch date, else creation date) and by price', async () => {
    expect(await names()).toEqual(['Launched Tee', 'Sold Out Tee', 'Heavyweight Tee', 'Quilted Gilet', 'Puffer Jacket']);
    expect(await names({ sort: 'price_asc' })).toEqual(['Launched Tee', 'Sold Out Tee', 'Heavyweight Tee', 'Quilted Gilet', 'Puffer Jacket']);
    expect(await names({ sort: 'price_desc' })).toEqual(['Puffer Jacket', 'Quilted Gilet', 'Heavyweight Tee', 'Sold Out Tee', 'Launched Tee']);
  });

  it('reports the total and whether there is more to load', async () => {
    const r = await queryShopListing({ query: query(), categoryIds: visibleIds, limit: 2 });
    expect([r.total, r.shown, r.hasMore]).toEqual([5, 2, true]);
  });
});

describe('search relevance', () => {
  it('finds products despite typos', async () => {
    expect(await names({ q: 'jaket' }, true)).toContain('Puffer Jacket');
    expect(await names({ q: 'heavywieght' }, true)).toContain('Heavyweight Tee');
  });

  it('matches category and colour names', async () => {
    // "Quilted Gilet" has no "jacket" in its name but lives in Jackets.
    expect(await names({ q: 'jackets' }, true)).toEqual(expect.arrayContaining(['Puffer Jacket', 'Quilted Gilet']));
    expect(await names({ q: `navy${RUN} tee` }, true)).toEqual(expect.arrayContaining(['Heavyweight Tee']));
  });

  it('ranks a name match above a category-only match', async () => {
    const shown = await names({ q: 'jacket' }, true);
    expect(shown[0]).toBe('Puffer Jacket');
    expect(shown.indexOf('Puffer Jacket')).toBeLessThan(shown.indexOf('Quilted Gilet'));
  });

  it('returns nothing for unrelated text', async () => {
    expect(await names({ q: 'zzqx' }, true)).toEqual([]);
  });

  it('combines search with filters', async () => {
    expect(await names({ q: 'tee', size: 'S' }, true)).toEqual(['Heavyweight Tee']);
  });
});
