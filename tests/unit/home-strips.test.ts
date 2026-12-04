import { describe, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock('@/server/shop/listing', () => ({ queryShopListing: vi.fn() }));
vi.mock('@/server/shop/visibility', () => ({ loadShopCategories: vi.fn(), subtreeIds: vi.fn() }));

const { fillStrip, STRIP_MAX } = await import('@/server/home/strips');

describe('fillStrip', () => {
  it('hides strips with fewer than 3 products', () => {
    expect(fillStrip([])).toBeNull();
    expect(fillStrip([1, 2])).toBeNull();
  });
  it('repeats short strips as whole sets until there are at least 6 items', () => {
    expect(fillStrip([1, 2, 3])).toEqual([1, 2, 3, 1, 2, 3]);
    expect(fillStrip([1, 2, 3, 4])).toEqual([1, 2, 3, 4, 1, 2, 3, 4]);
  });
  it('keeps 6–16 items as they are and caps at 16', () => {
    const ten = Array.from({ length: 10 }, (_, i) => i);
    expect(fillStrip(ten)).toEqual(ten);
    expect(fillStrip(Array.from({ length: 20 }, (_, i) => i))).toHaveLength(STRIP_MAX);
  });
});
