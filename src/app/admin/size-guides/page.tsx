import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/admin/EmptyState';
import { requirePermission } from '@/server/auth/session';
import { listSizeGuides } from '@/server/catalog/size-guides';
import { readSizeGuideTable } from '@/lib/catalog/size-guide';
import { PageHeader } from '../PageHeader';
import { FlashToast } from '../products/FlashToast';
import styles from '../manage.module.css';

export const metadata: Metadata = { title: 'Size guides' };

export default async function SizeGuidesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('categories.manage', { redirect: true });
  const [guides, raw] = await Promise.all([listSizeGuides(), searchParams]);
  const flash = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));

  return (
    <>
      <FlashToast params={flash} messages={{ deleted: 'Size guide deleted.' }} />
      <PageHeader
        title="Size guides"
        description="Measurement tables shown on product pages. Enter measurements in cm; shoppers can switch to inches."
        actions={
          <Link href="/admin/size-guides/new" className="btn btn--solid">
            + New size guide
          </Link>
        }
      />
      {guides.length ? (
        <ul className={styles.tree}>
          {guides.map((g) => {
            const t = readSizeGuideTable(g.content);
            return (
              <li key={g.id} className={styles.node}>
                <span className={styles.nodeName}>
                  <Link href={`/admin/size-guides/${g.id}`}>{g.name}</Link>
                  <span className={styles.muted}>
                    {g.category?.name ?? 'No category'} · {t.rows.length} sizes · {t.columns.slice(1).join(', ')}
                  </span>
                </span>
                <span className={styles.badge}>
                  {g._count.products} product{g._count.products === 1 ? '' : 's'}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState title="No size guides yet" description="Create one per fit, e.g. “Jackets – regular fit”, and assign it to a category." action={<Link href="/admin/size-guides/new">New size guide</Link>} />
      )}
    </>
  );
}
