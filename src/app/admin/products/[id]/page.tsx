import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { paiseToRupeesInput } from '@/lib/money';
import { requirePermission } from '@/server/auth/session';
import { getCloudinary } from '@/server/cloudinary';
import { getProductForEdit, getProductFormOptions } from '@/server/catalog/products';
import { PageHeader } from '../../PageHeader';
import { FlashToast } from '../FlashToast';
import { ImageManager } from '../ImageManager';
import { ProductActions } from '../ProductActions';
import { ProductForm } from '../ProductForm';
import styles from '../products.module.css';

export const metadata: Metadata = { title: 'Edit product' };

export default async function EditProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission('products.manage', { redirect: true });
  const { id } = await params;
  const [product, options, raw] = await Promise.all([getProductForEdit(id), getProductFormOptions(), searchParams]);
  if (!product) notFound();

  const orderLines = await db.orderItem.count({ where: { variant: { productId: id } } });
  const flash = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  // Colours used by this product, for tagging images.
  const productColors = [...new Map(product.variants.map((v) => [v.color.id, { id: v.color.id, name: v.color.name }])).values()];

  return (
    <>
      <FlashToast params={flash} />
      <PageHeader
        title={product.name}
        description={
          <>
            <Link href="/admin/products">← All products</Link> · SKU no. {String(product.skuNumber ?? 0).padStart(3, '0')}
          </>
        }
        actions={<ProductActions productId={product.id} name={product.name} canDelete={orderLines === 0} archived={product.status === 'ARCHIVED'} />}
      />

      {/* Keyed by updatedAt: after a save the form reloads with fresh numbers (stock, SKUs). */}
      <ProductForm
        key={product.updatedAt.toISOString()}
        options={options}
        initial={{
          id: product.id,
          updatedAt: product.updatedAt.toISOString(),
          skuNumber: product.skuNumber,
          name: product.name,
          slug: product.slug,
          categoryId: product.categoryId,
          status: product.status,
          tags: product.tags,
          launchAt: product.launchAt ? new Date(product.launchAt.getTime() + 330 * 60_000).toISOString().slice(0, 16) : '',
          showBeforeLaunch: product.showBeforeLaunch,
          description: product.description ?? '',
          fabric: product.fabric ?? '',
          fit: product.fit ?? '',
          careInstructions: product.careInstructions ?? '',
          defaultMrp: paiseToRupeesInput(product.defaultMrp),
          defaultPrice: paiseToRupeesInput(product.defaultPrice),
          gstRateOverride: product.gstRateOverride === null ? '' : String(product.gstRateOverride / 100),
          hsnCode: product.hsnCode ?? '',
          nonReturnable: product.nonReturnable,
          seoTitle: product.seoTitle ?? '',
          seoDescription: product.seoDescription ?? '',
          sizeGuideId: product.sizeGuideId ?? '',
          sizeGuideNote: product.sizeGuideNote ?? '',
          imageCount: product.images.length,
          variants: product.variants.map((v) => ({
            id: v.id,
            colorId: v.colorId,
            size: v.size,
            sku: v.sku,
            mrp: paiseToRupeesInput(v.mrp),
            price: paiseToRupeesInput(v.price),
            stock: String(v.stock),
            originalStock: v.stock,
            isActive: v.isActive,
            ordered: v._count.orderItems > 0 || v._count.stockMovements > 0,
          })),
        }}
      />

      <section className={styles.section} style={{ marginTop: 20 }} aria-labelledby="sec-images">
        <h2 id="sec-images">Images</h2>
        <p className={styles.sectionHint}>The first image is the cover. Drag (or use the arrows) to reorder, tag an image with a colour to show it for that colour only.</p>
        <ImageManager
          key={product.images.map((i) => `${i.id}:${i.position}`).join(',')}
          productId={product.id}
          uploadsEnabled={getCloudinary().configured()}
          colors={productColors}
          initial={product.images.map((i) => ({ id: i.id, url: i.url, alt: i.alt ?? '', colorId: i.colorId }))}
        />
      </section>
    </>
  );
}
