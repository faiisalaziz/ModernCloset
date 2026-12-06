import Link from 'next/link';
import type { ReactNode } from 'react';
import { PAGE_SIZE, activeFilterChips, activeFilterCount, clearedQuery, shopHref, shopSearchParams, type ShopQuery, type ShopSort } from '@/lib/shop/query';
import type { ShopFacets, ShopListing as Listing } from '@/server/shop/listing';
import { Breadcrumbs, type Crumb } from './Breadcrumbs';
import { FilterDrawer } from './FilterDrawer';
import { Filters, type CategoryLink } from './Filters';
import { ProductCard } from './ProductCard';
import { SortSelect } from './SortSelect';
import styles from './shop.module.css';

/** Everything on a listing page below the nav: breadcrumbs, title, filters, sort, grid, Load more. */
export function ShopListing({
  basePath,
  title,
  crumbs,
  siteUrl,
  query,
  listing,
  facets,
  categories,
  allLink,
  categoryLabel,
  empty,
}: {
  basePath: string;
  title: ReactNode;
  crumbs: Crumb[];
  siteUrl: string;
  query: ShopQuery;
  listing: Listing;
  facets: ShopFacets;
  categories: CategoryLink[];
  allLink: { href: string; active: boolean };
  categoryLabel?: string;
  empty?: ReactNode;
}) {
  const filterCount = activeFilterCount(query);
  const chips = activeFilterChips(basePath, query, { category: categoryLabel });
  const sorts: ShopSort[] = query.q ? ['relevance', 'newest', 'price_asc', 'price_desc'] : ['newest', 'price_asc', 'price_desc'];
  const sortHidden = [...shopSearchParams(query, { sort: query.q ? 'relevance' : 'newest' }).entries()] as [string, string][];
  const { products, total } = listing;

  return (
    <div className={styles.page}>
      <Breadcrumbs items={crumbs} siteUrl={siteUrl} />
      <div className={styles.head}>
        <h1 className={styles.title}>{title}</h1>
      </div>

      <div className={styles.bar}>
        <FilterDrawer
          count={filterCount}
          quick={{ size: facets.sizes.length > 0, colour: facets.colors.length > 0 }}
          active={{ size: query.sizes.length > 0, colour: query.colors.length > 0, price: query.min !== null || query.max !== null }}
        >
          <Filters action={basePath} query={query} facets={facets} categories={categories} allLink={allLink} />
        </FilterDrawer>
        <div className={styles.barEnd}>
          <p className={styles.count} aria-live="polite">
            {total === 1 ? '1 product' : `${total} products`}
          </p>
          <SortSelect action={basePath} hidden={sortHidden} sort={query.sort} sorts={sorts} />
        </div>
      </div>

      <div>
        <div>
          {chips.length > 0 && (
            <ul className={styles.chips} aria-label="Active filters">
              {chips.map((c) => (
                <li key={c.label}>
                  <Link href={c.href} className={styles.chip} scroll={false} aria-label={`Remove filter: ${c.label}`}>
                    {c.label} <b aria-hidden="true">×</b>
                  </Link>
                </li>
              ))}
              {chips.length > 1 && (
                <li>
                  <Link href={shopHref(basePath, clearedQuery(query))} className={styles.chip} scroll={false}>
                    Clear all
                  </Link>
                </li>
              )}
            </ul>
          )}

          {products.length === 0 ? (
            (empty ?? (
              <div className={styles.empty}>
                <h2>{filterCount > 0 ? 'No products match these filters' : 'Nothing here yet'}</h2>
                <p>
                  {filterCount > 0
                    ? 'Try removing a filter or widening the price range.'
                    : 'New pieces arrive in small batches. Have a look at the rest of the shop in the meantime.'}
                </p>
                {filterCount > 0 ? (
                  <Link className="btn btn--solid" href={shopHref(basePath, clearedQuery(query))}>
                    Clear filters
                  </Link>
                ) : (
                  <Link className="btn btn--solid" href="/shop">
                    Browse all products
                  </Link>
                )}
              </div>
            ))
          ) : (
            <>
              <ul className={styles.grid}>
                {products.map((p, i) => (
                  <li key={p.id}>
                    <ProductCard product={p} priority={i < 4} headingLevel={2} />
                  </li>
                ))}
              </ul>
              <div className={styles.more}>
                <span>
                  Showing {products.length} of {total}
                </span>
                <div className={styles.progress} aria-hidden="true">
                  <span style={{ width: `${Math.round((products.length / Math.max(total, 1)) * 100)}%` }} />
                </div>
                {listing.hasMore && (
                  // A real link (?page=2 shows pages 1–2): works without JavaScript, keeps your place on Back.
                  <Link className="btn btn--solid" href={shopHref(basePath, query, { page: query.page + 1 })} scroll={false} rel="next">
                    Load {Math.min(PAGE_SIZE, total - products.length)} more
                  </Link>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Grid placeholder shown while a listing page loads. */
export function ShopSkeleton() {
  return (
    <div className={styles.page} aria-busy="true" aria-label="Loading products">
      <div className={`${styles.skel} ${styles.skelTitle}`} />
      <div>
        <ul className={styles.grid}>
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i}>
              <div className={`${styles.skel} ${styles.skelMedia}`} />
              <div className={`${styles.skel} ${styles.skelLine}`} />
              <div className={`${styles.skel} ${styles.skelLineShort}`} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
