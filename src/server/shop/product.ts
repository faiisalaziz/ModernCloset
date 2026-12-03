import { unstable_cache } from 'next/cache';
import { db } from '@/lib/db';
import { readSizeGuideTable, type SizeGuideTable } from '@/lib/catalog/size-guide';
import { isSoldOut, toPublicVariants, type PublicColor, type PublicVariant } from '@/lib/catalog/availability';
import { sortSizes, type ShopTag } from '@/lib/shop/query';
import { getShopCategories } from './catalog';
import type { ShopCategory } from './visibility';

// The product page's data. Only what a shopper may see leaves this file: no exact stock above 5,
// no costs, no SKUs of inactive variants.

export type ProductPageData = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  fabric: string | null;
  fit: string | null;
  careInstructions: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  tags: ShopTag[];
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  launchAt: string | null;
  categoryId: string;
  images: { url: string; alt: string; width: number | null; height: number | null; colorId: string | null }[];
  colors: PublicColor[];
  sizes: string[];
  variants: PublicVariant[];
  sizeGuide: { name: string; table: SizeGuideTable } | null;
  sizeGuideNote: string | null;
  /** "Coming soon" before launchAt instead of hidden. */
  showBeforeLaunch: boolean;
  ratingCount: number;
  ratingSum: number;
};

/** Loads a product by slug whatever its status (the page decides who may see it). */
export async function queryProductPage(slug: string): Promise<ProductPageData | null> {
  const p = await db.product.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      name: true,
      description: true,
      fabric: true,
      fit: true,
      careInstructions: true,
      seoTitle: true,
      seoDescription: true,
      tags: true,
      status: true,
      launchAt: true,
      categoryId: true,
      sizeGuideNote: true,
      showBeforeLaunch: true,
      ratingCount: true,
      ratingSum: true,
      sizeGuide: { select: { name: true, content: true } },
      images: { orderBy: { position: 'asc' }, select: { url: true, alt: true, width: true, height: true, colorId: true } },
      variants: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          size: true,
          colorId: true,
          price: true,
          mrp: true,
          stock: true,
          reservedStock: true,
          isActive: true,
          color: { select: { id: true, name: true, hex: true } },
        },
      },
    },
  });
  if (!p) return null;

  const variants = toPublicVariants(p.variants);
  const colors = new Map<string, PublicColor>();
  for (const v of p.variants) {
    if (!v.isActive || colors.has(v.colorId)) continue;
    colors.set(v.colorId, { ...v.color, soldOut: isSoldOut(variants.filter((x) => x.colorId === v.colorId)) });
  }

  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    fabric: p.fabric,
    fit: p.fit,
    careInstructions: p.careInstructions,
    seoTitle: p.seoTitle,
    seoDescription: p.seoDescription,
    tags: p.tags,
    status: p.status,
    launchAt: p.launchAt?.toISOString() ?? null,
    categoryId: p.categoryId,
    images: p.images.map((i) => ({ url: i.url, alt: i.alt ?? p.name, width: i.width, height: i.height, colorId: i.colorId })),
    colors: [...colors.values()],
    sizes: sortSizes(variants.map((v) => v.size)),
    variants,
    sizeGuide: p.sizeGuide ? { name: p.sizeGuide.name, table: readSizeGuideTable(p.sizeGuide.content) } : null,
    sizeGuideNote: p.sizeGuideNote,
    showBeforeLaunch: p.showBeforeLaunch,
    ratingCount: p.ratingCount,
    ratingSum: p.ratingSum,
  };
}

/** Cached for shoppers; admin saves expire it at once ("catalog" and "product:<slug>" tags). */
export function getProductPage(slug: string) {
  return unstable_cache(() => queryProductPage(slug), ['product-page', slug], { tags: ['catalog', `product:${slug}`], revalidate: 60 })();
}

/** Same rule as the shop: PUBLISHED, launched (or shown as Coming soon), category and its parents active. */
export function isVisibleToShoppers(p: Pick<ProductPageData, 'status' | 'launchAt' | 'categoryId' | 'showBeforeLaunch'>, categories: ShopCategory[], now = new Date()): boolean {
  if (p.status !== 'PUBLISHED') return false;
  if (p.launchAt && new Date(p.launchAt) > now && !p.showBeforeLaunch) return false;
  return categories.some((c) => c.id === p.categoryId);
}

export async function shopCategoryFor(categoryId: string) {
  return (await getShopCategories()).find((c) => c.id === categoryId) ?? null;
}

const rupees = (paise: number) => (paise / 100).toFixed(2);

/** schema.org Product data for search engines (prices in INR, availability from stock). */
export function productJsonLd(p: ProductPageData, url: string, reviews: { rating: number; title: string | null; body: string | null; createdAt: Date; user: { name: string | null } }[] = []) {
  const prices = p.variants.map((v) => v.price);
  const availability = isSoldOut(p.variants) ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock';
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    url,
    image: p.images.slice(0, 6).map((i) => i.url),
    description: p.seoDescription ?? p.description?.slice(0, 500) ?? undefined,
    brand: { '@type': 'Brand', name: 'Modern Closet' },
    offers:
      prices.length === 0 || (p.launchAt && new Date(p.launchAt) > new Date())
        ? undefined
        : low === high
          ? { '@type': 'Offer', priceCurrency: 'INR', price: rupees(low), availability, url, itemCondition: 'https://schema.org/NewCondition' }
          : { '@type': 'AggregateOffer', priceCurrency: 'INR', lowPrice: rupees(low), highPrice: rupees(high), offerCount: p.variants.length, availability, url },
    // Only real, approved reviews (and only when there are some).
    ...(p.ratingCount > 0
      ? {
          aggregateRating: { '@type': 'AggregateRating', ratingValue: (p.ratingSum / p.ratingCount).toFixed(1), reviewCount: p.ratingCount, bestRating: 5, worstRating: 1 },
          review: reviews.slice(0, 5).map((r) => ({
            '@type': 'Review',
            reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
            author: { '@type': 'Person', name: (r.user.name?.trim().split(/\s+/)[0] || 'Customer').slice(0, 30) },
            datePublished: r.createdAt.toISOString().slice(0, 10),
            ...(r.title ? { name: r.title } : {}),
            ...(r.body ? { reviewBody: r.body.slice(0, 1000) } : {}),
          })),
        }
      : {}),
  };
}
