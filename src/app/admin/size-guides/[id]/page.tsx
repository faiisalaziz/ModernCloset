import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { readSizeGuideTable } from '@/lib/catalog/size-guide';
import { requirePermission } from '@/server/auth/session';
import { PageHeader } from '../../PageHeader';
import { FlashToast } from '../../products/FlashToast';
import { SizeGuideEditor } from '../SizeGuideEditor';
import { listCategoryOptions } from '@/server/catalog/categories';

export const metadata: Metadata = { title: 'Edit size guide' };

export default async function EditSizeGuidePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('categories.manage', { redirect: true });
  const { id } = await params;
  const [guide, categories, raw] = await Promise.all([
    db.sizeGuide.findUnique({ where: { id }, include: { _count: { select: { products: true } } } }),
    listCategoryOptions().then((list) => list.map((c) => ({ id: c.id, name: c.label }))),
    searchParams,
  ]);
  if (!guide) notFound();
  const flash = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  return (
    <>
      <FlashToast params={flash} messages={{ created: 'Size guide created.' }} />
      <PageHeader title={guide.name} description={<><Link href="/admin/size-guides">← All size guides</Link> · used by {guide._count.products} product{guide._count.products === 1 ? '' : 's'}</>} />
      <SizeGuideEditor
        key={guide.updatedAt.toISOString()}
        id={guide.id}
        initial={{ name: guide.name, categoryId: guide.categoryId ?? '', table: readSizeGuideTable(guide.content) }}
        categories={categories}
        productCount={guide._count.products}
      />
    </>
  );
}
