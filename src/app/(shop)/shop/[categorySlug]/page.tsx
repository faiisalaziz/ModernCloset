import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { ShopListing, ShopSkeleton } from '@/components/shop/ShopListing';
import { hasBlankParams, parseShopQuery, shopHref, type ShopQuery } from '@/lib/shop/query';
import { listingRobots } from '@/lib/seo';
import { siteUrl } from '@/lib/site';
import { getShopCategories, getShopCategory, getShopFacets, getShopListing } from '@/server/shop/catalog';
import { subtreeIds, type ShopCategory } from '@/server/shop/visibility';

type Props = {
  params: Promise<{ categorySlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { categorySlug } = await params;
  const category = await getShopCategory(categorySlug);
  if (!category) return { title: 'Category not found', robots: { index: false } };
  const lower = category.name.toLowerCase();
  const parent = category.path.length > 1 ? category.path[category.path.length - 2]!.name.toLowerCase() : null;
  return {
    title: `Men's ${category.name}`,
    description: `Shop men's ${lower}${parent ? ` (${parent})` : ''} at Modern Closet. Clean cuts, considered fabrics and new drops in small batches, priced in rupees.`,
    alternates: { canonical: `/shop/${category.slug}` },
    robots: listingRobots(await searchParams),
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { categorySlug } = await params;
  const categories = await getShopCategories();
  const category = categories.find((c) => c.slug === categorySlug);
  if (!category) notFound();

  const raw = await searchParams;
  const query = parseShopQuery(raw);
  if (hasBlankParams(raw)) redirect(shopHref(`/shop/${category.slug}`, query, { page: query.page }));
  const ids = subtreeIds(categories, category.id);

  // The checks above run before anything is sent, so an unknown category is a real 404.
  // The grid then streams in behind a skeleton.
  return (
    <Suspense key={shopHref('', query)} fallback={<ShopSkeleton />}>
      <CategoryResults category={category} categories={categories} ids={ids} query={query} />
    </Suspense>
  );
}

async function CategoryResults({
  category,
  categories,
  ids,
  query,
}: {
  category: ShopCategory;
  categories: ShopCategory[];
  ids: string[];
  query: ShopQuery;
}) {
  const [listing, facets] = await Promise.all([getShopListing(query, ids), getShopFacets(ids)]);
  const basePath = `/shop/${category.slug}`;

  return (
    <ShopListing
      basePath={basePath}
      title={category.name}
      crumbs={[
        { name: 'Home', href: '/' },
        { name: 'Shop', href: '/shop' },
        ...category.path.map((p) => ({ name: p.name, href: `/shop/${p.slug}` })),
      ]}
      siteUrl={siteUrl()}
      query={query}
      listing={listing}
      facets={facets}
      categories={categories.map((c) => ({ category: c, href: shopHref(`/shop/${c.slug}`, query), active: c.id === category.id }))}
      allLink={{ href: shopHref('/shop', query), active: false }}
    />
  );
}
