import { unstable_cache } from 'next/cache';
import { parseShopQuery } from '@/lib/shop/query';
import { queryShopListing } from './listing';
import { loadShopCategories, subtreeIds } from './visibility';

// The store menu (header mega-menu, mobile menu, home editorial blocks): top-level categories that have at
// least one visible product, with their subcategories and one product photo to show next to them. Read-only,
// built from the same visibility rule as every storefront query, cached under the "catalog" tag.

export type MenuCategory = {
  name: string;
  slug: string;
  /** Visible products in this category and its subcategories. */
  count: number;
  children: { name: string; slug: string }[];
  /** A product photo from the category: the third newest when there is one, so it differs from the home hero's photos. */
  image: { url: string; alt: string; productName: string } | null;
};

/** At most this many categories in the header (the rest are under "Shop all"). */
export const MENU_MAX = 5;

export async function loadStoreMenu(): Promise<MenuCategory[]> {
  const categories = await loadShopCategories();
  const roots = categories.filter((c) => c.parentId === null);
  const query = parseShopQuery({});
  const out = await Promise.all(
    roots.map(async (root): Promise<MenuCategory | null> => {
      const listing = await queryShopListing({ query, categoryIds: subtreeIds(categories, root.id), limit: 4 });
      if (listing.total === 0) return null;
      const withImage = listing.products.filter((p) => p.images[0]);
      const pick = withImage[2] ?? withImage[1] ?? withImage[0];
      return {
        name: root.name,
        slug: root.slug,
        count: listing.total,
        children: categories.filter((c) => c.parentId === root.id).map((c) => ({ name: c.name, slug: c.slug })),
        image: pick ? { url: pick.images[0]!.url, alt: pick.images[0]!.alt || pick.name, productName: pick.name } : null,
      };
    }),
  );
  return out.filter((c): c is MenuCategory => c !== null);
}

export const getStoreMenu = unstable_cache(loadStoreMenu, ['store-menu'], { tags: ['catalog'], revalidate: 60 });
