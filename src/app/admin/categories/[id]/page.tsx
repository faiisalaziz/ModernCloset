import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { requirePermission } from '@/server/auth/session';
import { getCloudinary } from '@/server/cloudinary';
import { PageHeader } from '../../PageHeader';
import { FlashToast } from '../../products/FlashToast';
import styles from '../../manage.module.css';
import { CategoryForm } from '../CategoryForm';
import { CategoryImage } from '../CategoryImage';
import { listCategoryOptions } from '@/server/catalog/categories';

export const metadata: Metadata = { title: 'Edit category' };

export default async function EditCategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission('categories.manage', { redirect: true });
  const { id } = await params;
  const [category, categories, raw] = await Promise.all([
    db.category.findUnique({ where: { id }, include: { _count: { select: { products: true, children: true } } } }),
    listCategoryOptions(),
    searchParams,
  ]);
  if (!category) notFound();
  const flash = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const blockers = [
    category._count.products ? `${category._count.products} product${category._count.products === 1 ? '' : 's'}` : null,
    category._count.children ? `${category._count.children} subcategor${category._count.children === 1 ? 'y' : 'ies'}` : null,
  ].filter((x): x is string => !!x);

  return (
    <>
      <FlashToast params={flash} messages={{ created: 'Category created. Add an image if you like.' }} />
      <PageHeader
        title={category.name}
        description={
          <>
            <Link href="/admin/categories">← All categories</Link> · <Link href={`/admin/categories/new?parent=${category.id}`}>+ Add a subcategory</Link>
          </>
        }
      />
      <div className={styles.stack}>
        <CategoryForm
          key={category.updatedAt.toISOString()}
          initial={{ id: category.id, name: category.name, slug: category.slug, parentId: category.parentId, isActive: category.isActive, nonReturnable: category.nonReturnable }}
          categories={categories}
          blockers={blockers}
        />
        <CategoryImage categoryId={category.id} url={category.imageUrl} uploadsEnabled={getCloudinary().configured()} />
      </div>
    </>
  );
}
