import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/admin/EmptyState';
import { requirePermission } from '@/server/auth/session';
import { listCategoryTree } from '@/server/catalog/categories';
import { MAX_CATEGORY_DEPTH } from '@/lib/catalog/category-tree';
import { PageHeader } from '../PageHeader';
import { FlashToast } from '../products/FlashToast';
import { CategoryTree, type TreeCategory } from './CategoryTree';

export const metadata: Metadata = { title: 'Categories' };

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('categories.manage', { redirect: true });
  const [tree, raw] = await Promise.all([listCategoryTree(), searchParams]);
  const flash = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));

  // Plain data for the client component.
  const toClient = (nodes: typeof tree): TreeCategory[] =>
    nodes.map((n) => ({
      id: n.id,
      name: n.name,
      slug: n.slug,
      parentId: n.parentId,
      isActive: n.isActive,
      imageUrl: n.imageUrl,
      products: n._count.products,
      depth: n.depth,
      children: toClient(n.children),
    }));

  return (
    <>
      <FlashToast params={flash} messages={{ deleted: 'Category deleted.' }} />
      <PageHeader
        title="Categories"
        description={`Drag (or use the arrows) to reorder within a level. Up to ${MAX_CATEGORY_DEPTH} levels deep.`}
        actions={
          <Link href="/admin/categories/new" className="btn btn--solid">
            + New category
          </Link>
        }
      />
      {tree.length ? (
        // Keyed by content so the tree resets after a save elsewhere.
        <CategoryTree key={JSON.stringify(toClient(tree))} tree={toClient(tree)} />
      ) : (
        <EmptyState title="No categories yet" description="Create your first category, e.g. Jackets." action={<Link href="/admin/categories/new">New category</Link>} />
      )}
    </>
  );
}
