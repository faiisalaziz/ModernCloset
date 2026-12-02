import { describe, expect, it } from 'vitest';
import { buildTree, depthOf, descendantsOf, parentProblem, subtreeHeight } from '../../src/lib/catalog/category-tree';
import { cmToInches, sizeGuideTableSchema } from '../../src/lib/catalog/size-guide';
import { slugify, uniqueSlug } from '../../src/lib/slug';

// Bottoms › Jeans › Slim, plus Tees (top level) and Shirts › Linen
const nodes = [
  { id: 'bottoms', parentId: null },
  { id: 'jeans', parentId: 'bottoms' },
  { id: 'slim', parentId: 'jeans' },
  { id: 'tees', parentId: null },
  { id: 'shirts', parentId: null },
  { id: 'linen', parentId: 'shirts' },
];

describe('category tree rules', () => {
  it('measures depth and subtrees', () => {
    expect(depthOf('bottoms', nodes)).toBe(1);
    expect(depthOf('slim', nodes)).toBe(3);
    expect([...descendantsOf('bottoms', nodes)].sort()).toEqual(['jeans', 'slim']);
    expect(subtreeHeight('bottoms', nodes)).toBe(3);
    expect(subtreeHeight('tees', nodes)).toBe(1);
  });

  it('allows normal moves', () => {
    expect(parentProblem(null, null, nodes)).toBeNull(); // new top-level
    expect(parentProblem(null, 'jeans', nodes)).toBeNull(); // new level-3
    expect(parentProblem('tees', 'shirts', nodes)).toBeNull();
    expect(parentProblem('linen', null, nodes)).toBeNull(); // back to top level
  });

  it('blocks a category being its own parent', () => {
    expect(parentProblem('tees', 'tees', nodes)).toMatch(/own parent/);
  });

  it('blocks moving a category under its own subcategory (a loop)', () => {
    expect(parentProblem('bottoms', 'jeans', nodes)).toMatch(/own subcategories/);
    expect(parentProblem('bottoms', 'slim', nodes)).toMatch(/own subcategories/);
  });

  it('blocks trees deeper than 3 levels, counting the moved subtree', () => {
    expect(parentProblem(null, 'slim', nodes)).toMatch(/at most 3 levels/); // would be level 4
    expect(parentProblem('shirts', 'jeans', nodes)).toMatch(/at most 3 levels/); // Shirts › Linen under level 2 → 4 levels
    expect(parentProblem('shirts', 'tees', nodes)).toBeNull(); // Tees › Shirts › Linen = 3
  });

  it('rejects a parent that no longer exists', () => {
    expect(parentProblem('tees', 'gone', nodes)).toMatch(/no longer exists/);
  });

  it('builds a nested tree in sort order, keeping orphans at the top', () => {
    const tree = buildTree([
      { id: 'b', parentId: null, sortOrder: 1, name: 'B' },
      { id: 'a', parentId: null, sortOrder: 0, name: 'A' },
      { id: 'a1', parentId: 'a', sortOrder: 0, name: 'A1' },
      { id: 'orphan', parentId: 'missing', sortOrder: 5, name: 'Orphan' },
    ]);
    expect(tree.map((n) => n.id)).toEqual(['a', 'b', 'orphan']);
    expect(tree[0]!.children.map((n) => [n.id, n.depth])).toEqual([['a1', 2]]);
  });

  it('does not loop forever on corrupt (cyclic) data', () => {
    const loop = [
      { id: 'x', parentId: 'y' },
      { id: 'y', parentId: 'x' },
    ];
    expect(depthOf('x', loop)).toBe(2);
    expect(subtreeHeight('x', loop)).toBeGreaterThan(0);
  });
});

describe('slugs', () => {
  it('slugify handles punctuation, accents, apostrophes and length', () => {
    expect(slugify("Men's Slim-Fit Jeans (2026)")).toBe('mens-slim-fit-jeans-2026');
    expect(slugify('Café  Crème')).toBe('cafe-creme');
    expect(slugify('---')).toBe('');
    const long = slugify('very long category name '.repeat(20));
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.endsWith('-')).toBe(false);
  });

  it('uniqueSlug adds -2, -3… and keeps within the length limit', async () => {
    const taken = new Set(['jeans', 'jeans-2']);
    const isTaken = async (s: string) => taken.has(s);
    expect(await uniqueSlug('Jeans', isTaken)).toBe('jeans-3');
    expect(await uniqueSlug('Shorts', isTaken)).toBe('shorts');
    expect(await uniqueSlug('!!!', isTaken)).toBe('item');

    const base = 'a'.repeat(80);
    const fullTaken = async (s: string) => s === base;
    const next = await uniqueSlug(base, fullTaken);
    expect(next).toBe(`${'a'.repeat(78)}-2`);
    expect(next.length).toBe(80);
  });
});

describe('size guides', () => {
  const table = { columns: ['Size', 'Chest', 'Length'], rows: [['M', '96-100', '70'], ['L', '101.5', '72']] };

  it('accepts numbers and ranges in cm', () => expect(sizeGuideTableSchema.safeParse(table).success).toBe(true));

  it('rejects text in measurement cells, missing labels, repeated sizes and ragged rows', () => {
    const bad = sizeGuideTableSchema.safeParse({
      columns: ['Size', 'Chest'],
      rows: [['M', 'wide'], ['', '90'], ['m', '92'], ['XL']],
    });
    const messages = bad.error!.issues.map((i) => i.message).join(' | ');
    expect(messages).toMatch(/isn’t a measurement/);
    expect(messages).toMatch(/needs a size label/);
    expect(messages).toMatch(/only once/);
    expect(messages).toMatch(/wrong number of cells/);
  });

  it('needs at least one measurement column and at most 10', () => {
    expect(sizeGuideTableSchema.safeParse({ columns: ['Size'], rows: [['M']] }).success).toBe(false);
    expect(sizeGuideTableSchema.safeParse({ columns: Array.from({ length: 11 }, (_, i) => `C${i}`), rows: [Array(11).fill('1')] }).success).toBe(false);
  });

  it('converts cm to inches, including ranges', () => {
    expect(cmToInches('96')).toBe('37.8');
    expect(cmToInches('96-100')).toBe('37.8–39.4');
    expect(cmToInches('101.6')).toBe('40');
    expect(cmToInches('M')).toBe('M');
  });
});

describe('category dropdown order', () => {
  it('lists parents followed by their subcategories, indented', async () => {
    const { categoryOptions } = await import('../../src/lib/catalog/category-tree');
    const opts = categoryOptions([
      { id: 'jackets', parentId: null, sortOrder: 0, name: 'Jackets' },
      { id: 'jeans', parentId: 'bottoms', sortOrder: 0, name: 'Jeans' },
      { id: 'bottoms', parentId: null, sortOrder: 1, name: 'Bottoms' },
      { id: 'slim', parentId: 'jeans', sortOrder: 0, name: 'Slim' },
    ]);
    expect(opts.map((o) => o.label)).toEqual(['Jackets', 'Bottoms', '— Jeans', '— — Slim']);
  });
});
