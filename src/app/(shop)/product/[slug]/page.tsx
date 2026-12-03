import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { Breadcrumbs } from '@/components/shop/Breadcrumbs';
import { ProductCard } from '@/components/shop/ProductCard';
import { Accordions } from '@/components/product/Accordions';
import { PincodeCheck } from '@/components/product/PincodeCheck';
import { ProductView } from '@/components/product/ProductView';
import { RecentlyViewed } from '@/components/product/RecentlyViewed';
import { ProductReviews } from '@/components/reviews/ProductReviews';
import { approvedReviews, myReviewState, reviewSummary } from '@/server/reviews/reviews';
import styles from '@/components/product/product.module.css';
import { imageUrl } from '@/lib/catalog/image-rules';
import { isCloudinaryUrl } from '@/lib/catalog/cloudinary-loader';
import { can } from '@/lib/permissions';
import { parseShopQuery } from '@/lib/shop/query';
import { siteUrl } from '@/lib/site';
import { getCurrentUser } from '@/server/auth/session';
import { getSettings } from '@/server/settings';
import { getShopCategories, getShopListing } from '@/server/shop/catalog';
import { getProductPage, isVisibleToShoppers, productJsonLd, queryProductPage } from '@/server/shop/product';

type Props = { params: Promise<{ slug: string }> };

/**
 * Who may see this product: shoppers only when it's visible (PUBLISHED, launched, category active);
 * staff with products.manage may preview anything. Everyone else gets a 404.
 */
const loadForViewer = cache(async (slug: string) => {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const [product, categories] = await Promise.all([getProductPage(slug), getShopCategories()]);
  if (product && isVisibleToShoppers(product, categories)) {
    return { product, categories, preview: false };
  }
  // Not visible: only staff may preview it, and they see fresh (uncached) data.
  const user = await getCurrentUser();
  if (!product || !can(user, 'products.manage')) return null;
  const fresh = await queryProductPage(slug);
  return fresh ? { product: fresh, categories, preview: true } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const found = await loadForViewer(slug);
  if (!found) return { title: 'Product not found', robots: { index: false } };
  const { product, preview } = found;
  const description = (product.seoDescription ?? product.description ?? `${product.name} from Modern Closet.`).replace(/\s+/g, ' ').slice(0, 160);
  const cover = product.images[0]?.url;
  const og = cover ? (isCloudinaryUrl(cover) ? imageUrl(cover, 'w_1200,h_630,c_fill,g_auto') : cover) : undefined;
  return {
    title: product.seoTitle ?? product.name,
    description,
    alternates: { canonical: `/product/${product.slug}` },
    robots: preview ? { index: false, follow: false } : undefined,
    openGraph: {
      type: 'website',
      title: product.seoTitle ?? product.name,
      description,
      url: `/product/${product.slug}`,
      images: og ? [{ url: og, width: 1200, height: 630, alt: product.name }] : undefined,
    },
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const found = await loadForViewer(slug);
  if (!found) notFound();
  const { product, categories, preview } = found;

  const category = categories.find((c) => c.id === product.categoryId) ?? null;
  const user = await getCurrentUser();
  const [settings, related, summary, reviews, mine] = await Promise.all([
    getSettings(),
    category ? getShopListing(parseShopQuery({}), [category.id]) : Promise.resolve(null),
    reviewSummary(product.id),
    approvedReviews(product.id),
    myReviewState(user?.id ?? null, product.id),
  ]);
  const relatedProducts = (related?.products ?? []).filter((p) => p.id !== product.id).slice(0, 8);
  const url = `${siteUrl()}/product/${product.slug}`;

  return (
    <div className={styles.page}>
      {preview && (
        <p className={styles.preview} role="status">
          <b>Preview.</b> Shoppers can’t see this product ({product.status.toLowerCase()}
          {product.launchAt && new Date(product.launchAt) > new Date() ? `, launches ${new Date(product.launchAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}` : ''}
          {!category ? ', its category is switched off' : ''}).
        </p>
      )}

      <Breadcrumbs
        siteUrl={siteUrl()}
        items={[
          { name: 'Home', href: '/' },
          { name: 'Shop', href: '/shop' },
          ...(category?.path.map((p) => ({ name: p.name, href: `/shop/${p.slug}` })) ?? []),
          { name: product.name, href: `/product/${product.slug}` },
        ]}
      />

      {!preview && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd(product, url, reviews)).replace(/</g, '\\u003c') }} />
      )}

      <ProductView
        productId={product.id}
        name={product.name}
        tags={product.tags}
        images={product.images}
        colors={product.colors}
        sizes={product.sizes}
        variants={product.variants}
        pricesIncludeGst={settings['gst.pricesIncludeGst']}
        sizeGuide={product.sizeGuide}
        sizeGuideNote={product.sizeGuideNote}
        launchAt={product.launchAt && new Date(product.launchAt) > new Date() ? product.launchAt : null}
      >
        <PincodeCheck />
        <Accordions
          description={product.description}
          fabric={product.fabric}
          fit={product.fit}
          careInstructions={product.careInstructions}
          shipping={{
            flatFee: settings['shipping.flatFeePaise'],
            freeAbove: settings['shipping.freeAbovePaise'],
            daysMin: settings['shipping.deliveryDaysMin'],
            daysMax: settings['shipping.deliveryDaysMax'],
          }}
        />
      </ProductView>

      {!preview && <ProductReviews productSlug={product.slug} summary={summary} reviews={reviews} loggedIn={!!user} canReview={mine.canReview} mine={mine.mine} />}

      {relatedProducts.length > 0 && (
        <section className={styles.strip} aria-labelledby="related-title">
          <h2 id="related-title" className={styles.stripTitle}>
            You may <em>also like</em>
          </h2>
          <ul className={styles.row}>
            {relatedProducts.map((p) => (
              <li key={p.id}>
                <ProductCard product={p} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {!preview && <RecentlyViewed slug={product.slug} />}
    </div>
  );
}
