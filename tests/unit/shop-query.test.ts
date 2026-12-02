import { describe, expect, it } from 'vitest';
import {
  MAX_PAGE,
  activeFilterChips,
  activeFilterCount,
  clearedQuery,
  parseShopQuery,
  searchWords,
  shopHref,
  sortSizes,
} from '../../src/lib/shop/query';
import { buildListingSql } from '../../src/server/shop/listing';

describe('parseShopQuery', () => {
  it('gives sensible defaults for an empty URL', () => {
    expect(parseShopQuery({})).toEqual({
      q: '',
      category: null,
      sizes: [],
      colors: [],
      min: null,
      max: null,
      tags: [],
      inStock: false,
      sort: 'newest',
      page: 1,
    });
  });

  it('reads repeated and comma-separated values, de-duplicated', () => {
    const q = parseShopQuery({ size: ['M', 'L,M'], color: 'Navy,black', tag: ['new', 'LIMITED', 'bogus'], instock: '1' });
    expect(q.sizes).toEqual(['M', 'L']);
    expect(q.colors).toEqual(['navy', 'black']);
    expect(q.tags).toEqual(['NEW', 'LIMITED']);
    expect(q.inStock).toBe(true);
  });

  it('reads URLSearchParams too', () => {
    const q = parseShopQuery(new URLSearchParams('size=S&size=XL&sort=price_desc'));
    expect(q.sizes).toEqual(['S', 'XL']);
    expect(q.sort).toBe('price_desc');
  });

  it('turns rupees into paise and swaps a reversed range', () => {
    expect(parseShopQuery({ min: '999', max: '1499.50' })).toMatchObject({ min: 99900, max: 149950 });
    expect(parseShopQuery({ min: '3000', max: '1000' })).toMatchObject({ min: 100000, max: 300000 });
    expect(parseShopQuery({ min: 'abc', max: '-5' })).toMatchObject({ min: null, max: null });
    expect(parseShopQuery({ min: '0' }).min).toBeNull();
  });

  it('drops bad sort and page values instead of failing', () => {
    expect(parseShopQuery({ sort: 'drop table' }).sort).toBe('newest');
    expect(parseShopQuery({ page: '-3' }).page).toBe(1);
    expect(parseShopQuery({ page: '2.5' }).page).toBe(1);
    expect(parseShopQuery({ page: '9999' }).page).toBe(MAX_PAGE);
  });

  it('only allows search text, category and relevance on the search page', () => {
    expect(parseShopQuery({ q: 'jacket', category: 'tees', sort: 'relevance' })).toMatchObject({ q: '', category: null, sort: 'newest' });
    expect(parseShopQuery({ q: '  wool   jacket ' }, { search: true })).toMatchObject({ q: 'wool jacket', sort: 'relevance' });
    expect(parseShopQuery({ q: 'x', category: 'Bad Slug!' }, { search: true }).category).toBeNull();
  });

  it('caps list lengths and value sizes', () => {
    const many = Array.from({ length: 50 }, (_, i) => `S${i}`);
    expect(parseShopQuery({ size: many }).sizes).toHaveLength(20);
    expect(parseShopQuery({ size: 'x'.repeat(21) }).sizes).toEqual([]);
    expect(parseShopQuery({ q: 'a'.repeat(200) }, { search: true }).q).toHaveLength(80);
  });
});

describe('shop URLs', () => {
  it('builds the same URL for the same filters, in a fixed order, without defaults', () => {
    const a = parseShopQuery({ tag: 'new', size: ['M', 'L'], color: 'navy', min: '1000', instock: '1', sort: 'price_asc', page: '3' });
    expect(shopHref('/shop/jackets', a, { page: a.page })).toBe('/shop/jackets?size=M&size=L&color=navy&min=1000&tag=new&instock=1&sort=price_asc&page=3');
    expect(shopHref('/shop', parseShopQuery({}))).toBe('/shop');
  });

  it('goes back to page 1 when a filter changes', () => {
    const q = parseShopQuery({ size: 'M', page: '4' });
    expect(shopHref('/shop', q, { sizes: ['L'] })).toBe('/shop?size=L');
    expect(shopHref('/shop', q, { page: 5 })).toBe('/shop?size=M&page=5');
  });

  it('round-trips through the parser', () => {
    const q = parseShopQuery({ size: 'M', color: 'olive', max: '2500', tag: ['bestseller'], sort: 'price_desc' });
    const again = parseShopQuery(new URLSearchParams(shopHref('/shop', q).split('?')[1]));
    expect(again).toEqual(q);
  });

  it('keeps the search text and default relevance sort on the search page', () => {
    const q = parseShopQuery({ q: 'jaket', size: 'M' }, { search: true });
    expect(shopHref('/search', q)).toBe('/search?q=jaket&size=M');
    expect(shopHref('/search', clearedQuery(q))).toBe('/search?q=jaket');
  });

  it('counts active filters (not sort, search text or page) and makes removable chips', () => {
    const q = parseShopQuery({ size: ['M', 'L'], color: 'navy', min: '500', max: '2000', instock: '1', sort: 'price_asc', page: '2' });
    expect(activeFilterCount(q)).toBe(5);
    const chips = activeFilterChips('/shop', q);
    expect(chips.map((c) => c.label)).toEqual(['Size M', 'Size L', 'Navy', '₹500 – ₹2000', 'In stock']);
    expect(chips[0]!.href).toBe('/shop?size=L&color=navy&min=500&max=2000&instock=1&sort=price_asc');
  });
});

describe('listing SQL', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  const sql = (raw: Record<string, string | string[]>, search = false) =>
    buildListingSql({ query: parseShopQuery(raw, { search }), categoryIds: ['c1', 'c2'], now, limit: 24 });

  it('always applies the visibility rule and the category scope', () => {
    const s = sql({});
    expect(s.sql).toContain(`p.status = 'PUBLISHED'`);
    expect(s.sql).toContain(`p."launchAt" IS NULL OR p."launchAt" <=`);
    expect(s.sql).toContain(`p."categoryId" = ANY(`);
    expect(s.sql).toContain(`v."isActive"`);
    expect(s.values).toContainEqual(now);
    expect(s.values).toContainEqual(['c1', 'c2']);
  });

  it('adds only the filters that are set, as parameters (never pasted into the SQL)', () => {
    const plain = sql({});
    expect(plain.sql).not.toContain('v.size');
    expect(plain.sql).not.toContain('reservedStock');

    const s = sql({ size: 'M', color: "navy'; drop table x;--", min: '1000', max: '2000', tag: 'new', instock: '1' });
    expect(s.sql).toContain('v.size = ANY(');
    expect(s.sql).toContain('lower(col.name) = ANY(');
    expect(s.sql).toContain('v.price >=');
    expect(s.sql).toContain('v.price <=');
    expect(s.sql).toContain('v.stock - v."reservedStock" > 0');
    expect(s.sql).toContain('p.tags &&');
    expect(s.sql).not.toContain('drop table');
    expect(s.values).toEqual(expect.arrayContaining([['M'], ["navy'; drop table x;--"], 100000, 200000, ['NEW']]));
  });

  it('orders by the chosen sort', () => {
    expect(sql({}).sql).toMatch(/ORDER BY released DESC, id/);
    expect(sql({ sort: 'price_asc' }).sql).toMatch(/ORDER BY min_price ASC/);
    expect(sql({ sort: 'price_desc' }).sql).toMatch(/ORDER BY min_price DESC/);
    expect(sql({ q: 'jacket' }, true).sql).toMatch(/ORDER BY score DESC/);
    expect(sql({ q: 'jacket', sort: 'price_asc' }, true).sql).toMatch(/ORDER BY min_price ASC/);
  });

  it('only joins the search step when there is search text', () => {
    expect(sql({}).sql).not.toContain('word_similarity');
    const s = sql({ q: 'navy jaket' }, true);
    expect(s.sql).toContain('word_similarity');
    expect(s.values).toEqual(expect.arrayContaining(['navy', 'jaket']));
  });
});

describe('helpers', () => {
  it('sorts sizes the way people expect', () => {
    expect(sortSizes(['XL', 'M', '32', 'S', 'One size', '30', 'XXL', 'L', 'M'])).toEqual(['S', 'M', 'L', 'XL', 'XXL', 'One size', '30', '32']);
  });

  it('splits search text into usable words', () => {
    expect(searchWords('Navy  JAKET, a x-l')).toEqual(['navy', 'jaket']);
    expect(searchWords('')).toEqual([]);
  });
});
