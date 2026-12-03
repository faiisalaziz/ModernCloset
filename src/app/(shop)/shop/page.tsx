import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { ShopListing, ShopSkeleton } from '@/components/shop/ShopListing';
import { hasBlankParams, parseShopQuery, shopHref, type ShopQuery } from '@/lib/shop/query';
import { listingRobots } from '@/lib/seo';
import { siteUrl } from '@/lib/site';
import { getShopCategories, getShopFacets, getShopListing } from '@/server/shop/catalog';

export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  return {
    title: "Shop all men's clothing",
    description:
      "Shop every piece at Modern Closet: men's jackets, tees, shirts, bottoms and accessories. Clean cuts, considered fabrics, new drops in small batches.",
    // Filtered, sorted and "Load more" views point search engines at the plain page and aren't indexed.
    alternates: { canonical: '/shop' },
    robots: listingRobots(await searchParams),
  };
}

export default async function ShopPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const query = parseShopQuery(raw);
  if (hasBlankParams(raw)) redirect(shopHref('/shop', query, { page: query.page }));
  return (
    <Suspense key={shopHref('', query)} fallback={<ShopSkeleton />}>
      <AllResults query={query} />
    </Suspense>
  );
}

async function AllResults({ query }: { query: ShopQuery }) {
  const categories = await getShopCategories();
  const ids = categories.map((c) => c.id);
  const [listing, facets] = await Promise.all([getShopListing(query, ids), getShopFacets(ids)]);

  return (
    <ShopListing
      basePath="/shop"
      title={
        <>
          The <em>shop</em>
        </>
      }
      crumbs={[
        { name: 'Home', href: '/' },
        { name: 'Shop', href: '/shop' },
      ]}
      siteUrl={siteUrl()}
      query={query}
      listing={listing}
      facets={facets}
      categories={categories.map((c) => ({ category: c, href: shopHref(`/shop/${c.slug}`, query), active: false }))}
      allLink={{ href: shopHref('/shop', query), active: true }}
    />
  );
}
