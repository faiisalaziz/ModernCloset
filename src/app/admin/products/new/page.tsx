import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/server/auth/session';
import { getProductFormOptions } from '@/server/catalog/products';
import { PageHeader } from '../../PageHeader';
import { ProductForm } from '../ProductForm';

export const metadata: Metadata = { title: 'New product' };

export default async function NewProductPage() {
  await requirePermission('products.manage', { redirect: true });
  const options = await getProductFormOptions();

  return (
    <>
      <PageHeader title="New product" description={<Link href="/admin/products">← All products</Link>} />
      <ProductForm
        options={options}
        initial={{
          name: '',
          slug: '',
          categoryId: '',
          status: 'DRAFT',
          tags: [],
          launchAt: '',
          showBeforeLaunch: false,
          description: '',
          fabric: '',
          fit: '',
          careInstructions: '',
          defaultMrp: '',
          defaultPrice: '',
          gstRateOverride: '',
          hsnCode: '',
          nonReturnable: false,
          seoTitle: '',
          seoDescription: '',
          sizeGuideId: '',
          sizeGuideNote: '',
          variants: [],
          imageCount: 0,
        }}
      />
    </>
  );
}
