import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, hrefWith, type Column } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import type { ReviewStatus } from '@/generated/prisma/client';
import { FIT_OPTIONS } from '@/lib/reviews/rules';
import { requirePermission } from '@/server/auth/session';
import { listReviewsForModeration, REVIEW_STATUSES } from '@/server/reviews/reviews';
import { PageHeader } from '../PageHeader';
import styles from '../orders/orders.module.css';
import { ModerateButtons } from './ModerateButtons';

export const metadata: Metadata = { title: 'Reviews' };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' });
type Row = Awaited<ReturnType<typeof listReviewsForModeration>>['rows'][number];

export default async function ReviewsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('reviews.manage', { redirect: true });
  const raw = await searchParams;
  const one = (k: string) => (Array.isArray(raw[k]) ? raw[k]![0] : (raw[k] as string | undefined));
  const status = (REVIEW_STATUSES.find((s) => s === one('status')) ?? 'PENDING') as ReviewStatus;
  const page = Math.max(1, Math.min(10_000, Number(one('page')) || 1));
  const { rows, total, counts } = await listReviewsForModeration(status, page);

  const columns: Column<Row>[] = [
    { key: 'createdAt', header: 'Written', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{when.format(r.createdAt)}</span> },
    {
      key: 'product',
      header: 'Product',
      render: (r) => (
        <Link href={`/product/${r.product.slug}`} target="_blank" style={{ textDecoration: 'underline' }}>
          {r.product.name}
        </Link>
      ),
    },
    {
      key: 'review',
      header: 'Review',
      render: (r) => (
        <div style={{ maxWidth: 520 }}>
          <b aria-label={`${r.rating} out of 5 stars`}>{'★'.repeat(r.rating) + '☆'.repeat(5 - r.rating)}</b> {r.title && <b>· {r.title}</b>}
          {r.body && <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14 }}>{r.body}</p>}
          <small style={{ display: 'block', color: 'var(--mute)', marginTop: 4 }}>
            {r.user.name ?? r.user.email} · verified buyer
            {r.fit ? ` · fit: ${FIT_OPTIONS.find((f) => f.value === r.fit)?.label.toLowerCase()}` : ''}
            {r.hiddenReason ? ` · hidden: ${r.hiddenReason}` : ''}
            {r.moderatedBy ? ` · by ${r.moderatedBy.name ?? r.moderatedBy.email}` : ''}
          </small>
        </div>
      ),
    },
    { key: 'actions', header: '', render: (r) => <ModerateButtons id={r.id} status={r.status} /> },
  ];

  return (
    <>
      <PageHeader title="Reviews" description="Only customers who received a product can review it. Nothing appears on the shop until it’s approved; edited reviews come back here." />
      <nav className={styles.tabs} aria-label="Reviews by status">
        {REVIEW_STATUSES.map((s) => (
          <Link key={s} href={hrefWith('/admin/reviews', {}, { status: s })} aria-current={status === s ? 'page' : undefined}>
            {s === 'PENDING' ? 'Waiting' : s.toLowerCase()} <span>{counts[s] ?? 0}</span>
          </Link>
        ))}
      </nav>
      <DataTable
        caption="Reviews"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={total}
        page={page}
        pageSize={25}
        basePath="/admin/reviews"
        params={{ status, page: String(page) }}
        empty={<EmptyState title={status === 'PENDING' ? 'Nothing waiting' : 'No reviews here'} description="New reviews from customers appear here first." />}
      />
    </>
  );
}
