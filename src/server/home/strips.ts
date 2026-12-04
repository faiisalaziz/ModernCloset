// Product strips on the homepage (src/components/home/MarqueeStrip.tsx). Same rules as the shop:
// published, launched, category visible, at least one variant in stock (the listing's in-stock filter).
// "Coming soon" products are left out. Cached with the shop's `catalog` tag, so admin product changes
// (revalidateCatalog) refresh the strips too; otherwise every 60 s.
import { unstable_cache } from 'next/cache';
import { parseShopQuery } from '@/lib/shop/query';
import { queryShopListing } from '@/server/shop/listing';
import { loadShopCategories, subtreeIds, type ShopCategory } from '@/server/shop/visibility';

export type StripItem = { id: string; slug: string; name: string; price: number; mrp: number; color: string | null; image: { url: string; alt: string } | null };
export type Strip = { key: string; title: string | null; href: string | null; items: StripItem[] };

/** Category strips, in page order: heading and which category slugs (with subcategories) feed it.
 *  "View all" opens /shop/<first slug that exists>. */
export const CATEGORY_STRIPS = [
  { key: 'pants', title: 'Pants', slugs: ['bottoms', 'pants', 'trousers', 'jeans'] },
  { key: 'outerwear', title: 'Outerwear', slugs: ['jackets', 'outerwear'] },
  { key: 't-shirts', title: 'T-shirts', slugs: ['t-shirts', 'tees'] },
  { key: 'footwear', title: 'Footwear', slugs: ['footwear', 'shoes', 'sneakers'] },
] as const;

export const STRIP_MAX = 16;
/** Fewer real products than this: the strip is hidden. */
export const STRIP_MIN = 3;
/** Fewer than this: items are repeated so the loop never shows a gap. */
export const STRIP_FILL = 6;

/** Hides strips that are too short and repeats short ones to fill the loop. Pure (tested). */
export function fillStrip<T>(items: T[]): T[] | null {
  if (items.length < STRIP_MIN) return null;
  const out = [...items];
  while (out.length < STRIP_FILL) out.push(...items);
  return out.slice(0, Math.max(STRIP_FILL, Math.min(out.length, STRIP_MAX)));
}

async function stripItems(categoryIds: string[], sort: 'newest' | 'price_desc'): Promise<StripItem[]> {
  if (!categoryIds.length) return [];
  const listing = await queryShopListing({ query: parseShopQuery({ instock: '1', sort }), categoryIds, limit: STRIP_MAX + 8 });
  return listing.products
    .filter((p) => !p.comingSoonAt && !p.soldOut)
    .slice(0, STRIP_MAX)
    .map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      price: p.price,
      mrp: p.mrp,
      color: p.colors.length === 1 ? p.colors[0]!.name : p.colors.length > 1 ? `${p.colors.length} colours` : null,
      image: p.images[0] ? { url: p.images[0].url, alt: p.images[0].alt || p.name } : null,
    }));
}

function rootsFor(categories: ShopCategory[], slugs: readonly string[]): ShopCategory[] {
  // In the order of `slugs`, so "View all" opens the first (main) matching category.
  return slugs.flatMap((slug) => categories.filter((c) => c.slug === slug));
}

function idsFor(categories: ShopCategory[], roots: ShopCategory[]): string[] {
  return [...new Set(roots.flatMap((r) => subtreeIds(categories, r.id)))];
}

export async function loadHomeStrips(): Promise<{ mixed: [Strip | null, Strip | null]; categories: Strip[] }> {
  const categories = await loadShopCategories();
  const all = categories.map((c) => c.id);
  const [newest, second] = await Promise.all([stripItems(all, 'newest'), stripItems(all, 'price_desc')]);
  // The second mixed strip leads with what the first didn't show, so the two rows look different.
  const firstIds = new Set(newest.map((p) => p.id));
  const secondOrdered = [...second.filter((p) => !firstIds.has(p.id)), ...second.filter((p) => firstIds.has(p.id))];

  const mixed1 = fillStrip(newest);
  const mixed2 = fillStrip(secondOrdered);
  const byCategory = await Promise.all(
    CATEGORY_STRIPS.map(async (s): Promise<Strip | null> => {
      const roots = rootsFor(categories, s.slugs);
      const items = fillStrip(await stripItems(idsFor(categories, roots), 'newest'));
      return items && roots[0] ? { key: s.key, title: s.title, href: `/shop/${roots[0].slug}`, items } : null;
    }),
  );
  return {
    mixed: [mixed1 ? { key: 'mixed-1', title: null, href: null, items: mixed1 } : null, mixed2 ? { key: 'mixed-2', title: null, href: null, items: mixed2 } : null],
    categories: byCategory.filter((s): s is Strip => s !== null),
  };
}

export const getHomeStrips = unstable_cache(loadHomeStrips, ['home-strips'], { tags: ['catalog'], revalidate: 60 });
