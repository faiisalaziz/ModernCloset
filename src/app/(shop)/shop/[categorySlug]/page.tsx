import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { ShopListing } from '@/components/shop/ShopListing';
import { hasBlankParams, parseShopQuery, shopHref } from '@/lib/shop/query';
import { siteUrl } from '@/lib/site';
import { getShopCategories, getShopCategory, getShopFacets, getShopListing } from '@/server/shop/catalog';
import { subtreeIds } from '@/server/shop/visibility';

type Props = {
  params: Promise<{ categorySlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { categorySlug } = await params;
  const category = await getShopCategory(categorySlug);
  if (!category) return { title: 'Category not found', robots: { index: false } };
  const lower = category.name.toLowerCase();
  const parent = category.path.length > 1 ? category.path[category.path.length - 2]!.name.toLowerCase() : null;
  return {
    title: `Men's ${category.name}`,
    description: `Shop men's ${lower}${parent ? ` (${parent})` : ''} at Modern Closet. Clean cuts, considered fabrics and new drops in small batches, priced in rupees.`,
    alternates: { canonical: `/shop/${category.slug}` },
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
