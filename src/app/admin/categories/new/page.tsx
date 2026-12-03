import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/server/auth/session';
import { PageHeader } from '../../PageHeader';
import { CategoryForm } from '../CategoryForm';
import { listCategoryOptions } from '@/server/catalog/categories';

export const metadata: Metadata = { title: 'New category' };

export default async function NewCategoryPage({ searchParams }: { searchParams: Promise<{ parent?: string }> }) {
  await requirePermission('categories.manage', { redirect: true });
  const [{ parent }, categories] = await Promise.all([searchParams, listCategoryOptions()]);

  return (
    <>
      <PageHeader title="New category" description={<Link href="/admin/categories">← All categories</Link>} />
      <CategoryForm
        initial={{ name: '', slug: '', parentId: categories.some((c) => c.id === parent) ? parent! : null, isActive: true, nonReturnable: false }}
        categories={categories}
        blockers={[]}
      />
      <p style={{ color: 'var(--mute)', fontSize: 14, marginTop: 16 }}>You can add an image after creating the category.</p>
    </>
  );
}
