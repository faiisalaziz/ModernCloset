import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ShopListing } from '@/components/shop/ShopListing';
import styles from '@/components/shop/shop.module.css';
import { hasBlankParams, parseShopQuery, shopHref } from '@/lib/shop/query';
import { siteUrl } from '@/lib/site';
import { getShopCategories, getShopFacets, getShopListing } from '@/server/shop/catalog';
import { subtreeIds } from '@/server/shop/visibility';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { q } = parseShopQuery(await searchParams, { search: true });
  return {
    title: q ? `Search: ${q}` : 'Search',
    description: "Search Modern Closet's men's clothing.",
    // Result pages are endless and thin: keep them out of search engines.
    robots: { index: false, follow: true },
    alternates: { canonical: '/search' },
  };
}

export default async function SearchPage({ searchParams }: Props) {
  const raw = await searchParams;
  const query = parseShopQuery(raw, { search: true });
  if (hasBlankParams(raw)) redirect(shopHref('/search', query, { page: query.page }));
  const categories = await getShopCategories();
  const current = query.category ? categories.find((c) => c.slug === query.category) : undefined;
  const scope = current ? subtreeIds(categories, current.id) : query.category ? [] : categories.map((c) => c.id);

  const [listing, facets] = query.q
    ? await Promise.all([getShopListing(query, scope), getShopFacets(scope)])
    : [
        { products: [], total: 0, shown: 0, hasMore: false },
        { sizes: [], colors: [] },
      ];

  return (
    <ShopListing
      basePath="/search"
      title={query.q ? <>“{query.q}”</> : 'Search'}
      crumbs={[
        { name: 'Home', href: '/' },
        { name: 'Search', href: '/search' },
      ]}
      siteUrl={siteUrl()}
      query={query}
      listing={listing}
      facets={facets}
      categories={categories.map((c) => ({ category: c, href: shopHref('/search', query, { category: c.slug }), active: c.slug === query.category }))}
      allLink={{ href: shopHref('/search', query, { category: null }), active: !query.category }}
      categoryLabel={current?.name}
      empty={
        <div className={styles.empty}>
          <h2>{query.q ? `No results for “${query.q}”` : 'What are you looking for?'}</h2>
          <p>
            {query.q
              ? 'Check the spelling, try a more general word like “jacket” or “tee”, or remove a filter.'
              : 'Use the search button at the top of the page, or browse the shop.'}
          </p>
          <Link className="btn btn--solid" href="/shop">
            Browse all products
          </Link>
        </div>
      }
    />
  );
}
