import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, hrefWith, type Column, type SearchParams } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import type { ReturnStatus } from '@/generated/prisma/client';
import { formatINR } from '@/lib/money';
import { requirePermission } from '@/server/auth/session';
import { listReturns, RETURN_STATUSES, RETURNS_PAGE_SIZE } from '@/server/returns/admin';
import { getSettings } from '@/server/settings';
import { PageHeader } from '../PageHeader';
import styles from '../orders/orders.module.css';
import { ReturnStatusBadge } from './ReturnStatusBadge';

export const metadata: Metadata = { title: 'Returns' };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
type Row = Awaited<ReturnType<typeof listReturns>>['rows'][number];

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('returns.manage', { redirect: true });
  const raw = await searchParams;
  const one = (k: string) => (Array.isArray(raw[k]) ? raw[k]![0] : (raw[k] as string | undefined));
  const status = RETURN_STATUSES.find((s) => s === one('status')) as ReturnStatus | undefined;
  const search = one('q')?.trim().slice(0, 60) || undefined;
  const page = Math.max(1, Math.min(10_000, Number(one('page')) || 1));
  const [{ rows, total, counts }, settings] = await Promise.all([listReturns({ status, search, page }), getSettings()]);
  const reasons = new Map(settings['returns.reasons'].map((r) => [r.code, r.label]));
  const params: SearchParams = { status, q: search, page: String(page) };

  const columns: Column<Row>[] = [
    {
      key: 'number',
      header: 'Return',
      render: (r) => (
        <Link href={`/admin/returns/${r.id}`} className={styles.orderLink}>
          {r.number}
        </Link>
      ),
    },
    { key: 'createdAt', header: 'Requested', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{when.format(r.createdAt)}</span> },
    {
      key: 'order',
      header: 'Order',
      render: (r) => (
        <span className={styles.customer}>
          <Link href={`/admin/orders/${r.order.orderNumber}`} style={{ textDecoration: 'underline' }}>
            {r.order.orderNumber}
          </Link>
          <small>{(r.order.shippingAddress as { fullName?: string } | null)?.fullName ?? r.order.email}</small>
        </span>
      ),
    },
    { key: 'type', header: 'Type', render: (r) => (r.type === 'EXCHANGE' ? 'Size exchange' : 'Refund') },
    { key: 'reason', header: 'Reason', render: (r) => reasons.get(r.reason) ?? r.reason },
    {
      key: 'items',
      header: 'Items',
      render: (r) => (
        <span style={{ whiteSpace: 'nowrap' }}>
          {r.items.reduce((s, i) => s + i.quantity, 0)} · {formatINR(r.items.reduce((s, i) => s + i.value, 0))}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (r) => <ReturnStatusBadge status={r.status} /> },
  ];

  return (
    <>
      <PageHeader title="Returns" description={`Return and size-exchange requests. Customers can ask within ${settings['returns.windowDays']} days of delivery (change it in Settings).`} />
      <nav className={styles.tabs} aria-label="Returns by status">
        <Link href={hrefWith('/admin/returns', { q: search }, {})} aria-current={!status ? 'page' : undefined}>
          All
        </Link>
        {RETURN_STATUSES.map((s) => (
          <Link key={s} href={hrefWith('/admin/returns', { q: search }, { status: s })} aria-current={status === s ? 'page' : undefined}>
            {s.toLowerCase()} <span>{counts[s] ?? 0}</span>
          </Link>
        ))}
      </nav>
      <DataTable
        caption="Returns"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={total}
        page={page}
        pageSize={RETURNS_PAGE_SIZE}
        basePath="/admin/returns"
        params={params}
        searchPlaceholder="Return number, order number or email"
        empty={<EmptyState title={status || search ? 'Nothing matches' : 'No returns yet'} description="Customers start returns from their delivered orders." />}
      />
    </>
  );
}
