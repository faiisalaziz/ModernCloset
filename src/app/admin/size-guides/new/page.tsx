import type { Metadata } from 'next';
import Link from 'next/link';
import { DEFAULT_SIZE_GUIDE } from '@/lib/catalog/size-guide';
import { requirePermission } from '@/server/auth/session';
import { PageHeader } from '../../PageHeader';
import { SizeGuideEditor } from '../SizeGuideEditor';
import { listCategoryOptions } from '@/server/catalog/categories';

export const metadata: Metadata = { title: 'New size guide' };

export default async function NewSizeGuidePage() {
  await requirePermission('categories.manage', { redirect: true });
  const categories = (await listCategoryOptions()).map((c) => ({ id: c.id, name: c.label }));
  return (
    <>
      <PageHeader title="New size guide" description={<Link href="/admin/size-guides">← All size guides</Link>} />
      <SizeGuideEditor initial={{ name: '', categoryId: '', table: DEFAULT_SIZE_GUIDE }} categories={categories} productCount={0} />
    </>
  );
}
