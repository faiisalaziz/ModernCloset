import { unstable_cache } from 'next/cache';
import type { ShopQuery } from '@/lib/shop/query';
import { queryShopFacets, queryShopListing, querySuggestions } from './listing';
import { loadShopCategories, subtreeIds, type ShopCategory } from './visibility';

// Cached storefront reads. Admin catalogue changes call revalidateCatalog(), which expires the
// "catalog" tag at once. Entries also expire after 60 s so scheduled launches (launchAt) appear on time.

const REVALIDATE_SECONDS = 60;
const TAGS = ['catalog'];

export const getShopCategories = unstable_cache(loadShopCategories, ['shop-categories'], { tags: TAGS, revalidate: REVALIDATE_SECONDS });

export async function getShopCategory(slug: string): Promise<ShopCategory | null> {
  return (await getShopCategories()).find((c) => c.slug === slug) ?? null;
}

/** Visible category ids to list: everything, or one category and its subcategories. */
export async function scopeIds(categorySlug: string | null): Promise<string[]> {
  const cats = await getShopCategories();
  if (!categorySlug) return cats.map((c) => c.id);
  const cat = cats.find((c) => c.slug === categorySlug);
  return cat ? subtreeIds(cats, cat.id) : [];
}

export function getShopListing(query: ShopQuery, categoryIds: string[]) {
  return unstable_cache(() => queryShopListing({ query, categoryIds }), ['shop-listing', JSON.stringify(query), categoryIds.join(',')], {
    tags: TAGS,
    revalidate: REVALIDATE_SECONDS,
  })();
}

export function getShopFacets(categoryIds: string[]) {
  return unstable_cache(() => queryShopFacets(categoryIds), ['shop-facets', categoryIds.join(',')], { tags: TAGS, revalidate: REVALIDATE_SECONDS })();
}

export function getSuggestions(q: string, categoryIds: string[]) {
  return unstable_cache(() => querySuggestions(q, categoryIds), ['shop-suggest', q.toLowerCase()], { tags: TAGS, revalidate: REVALIDATE_SECONDS })();
}
