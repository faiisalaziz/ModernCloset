import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, hrefWith, type Column, type SearchParams } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import { Button, SelectField, TextField } from '@/components/admin/Fields';
import { formatINR } from '@/lib/money';
import { ORDER_STATUSES, STATUS_LABELS } from '@/lib/orders/status';
import { requirePermission } from '@/server/auth/session';
import { addressOf, listOrders, ORDERS_PAGE_SIZE, parseOrderListQuery } from '@/server/orders/admin';
import adminStyles from '../admin.module.css';
import { PageHeader } from '../PageHeader';
import styles from './orders.module.css';
import { StatusBadge } from './StatusBadge';

export const metadata: Metadata = { title: 'Orders' };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

type Row = Awaited<ReturnType<typeof listOrders>>['rows'][number];

// Tabs for the statuses staff work through every day; the rest are in the Status filter.
const TABS = ['PAID', 'PROCESSING', 'SHIPPED', 'RETURN_REQUESTED', 'PENDING'] as const;

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('orders.manage', { redirect: true });
  const raw = await searchParams;
  const query = parseOrderListQuery(raw);
  const { rows, total, byStatus } = await listOrders(query);
  const params: SearchParams = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const filtered = Boolean(query.q || query.status || query.from || query.to || query.payment || query.place);
  const keep = { q: query.q, from: query.from, to: query.to, payment: query.payment, place: query.place };
  const exportHref = hrefWith('/api/admin/orders/export', { ...keep, status: query.status }, {});

  const columns: Column<Row>[] = [
    {
      key: 'orderNumber',
      header: 'Order',
      sortable: true,
      render: (r) => (
        <Link href={`/admin/orders/${r.orderNumber}`} className={styles.orderLink}>
          {r.orderNumber}
        </Link>
      ),
    },
    { key: 'placedAt', header: 'Placed', sortable: true, render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{when.format(r.placedAt)}</span> },
    {
      key: 'customer',
      header: 'Customer',
      render: (r) => (
        <span className={styles.customer}>
          <b>{addressOf(r.shippingAddress).fullName ?? '—'}</b>
          <small>
            {r.email}
            {r.userId ? '' : ' · guest'}
          </small>
        </span>
      ),
    },
    { key: 'items', header: 'Lines', render: (r) => r._count.items },
    { key: 'grandTotal', header: 'Total', sortable: true, render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{formatINR(r.grandTotal)}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span className={styles.statusCell}>
          <StatusBadge status={r.status} />
          {r.refundRequests.length > 0 && <span className={adminStyles.badge}>Refund requested</span>}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Orders"
        description="Pack, ship and track orders. Click an order to change its status, refund it or print the invoice."
        actions={
          <a href={exportHref} className="btn" download>
            Export CSV
          </a>
        }
      />

      <nav className={styles.tabs} aria-label="Orders by status">
        <Link href="/admin/orders" aria-current={!query.status ? 'page' : undefined}>
          All
        </Link>
        {TABS.map((s) => (
          <Link key={s} href={hrefWith('/admin/orders', keep, { status: s })} aria-current={query.status === s ? 'page' : undefined}>
            {STATUS_LABELS[s]} <span>{byStatus[s] ?? 0}</span>
          </Link>
        ))}
      </nav>

      <form className={adminStyles.filters} method="get" aria-label="Filter orders">
        {query.q && <input type="hidden" name="q" value={query.q} />}
        <SelectField
          name="status"
          label="Status"
          placeholder="Any status"
          defaultValue={query.status ?? ''}
          options={ORDER_STATUSES.map((s) => ({ value: s, label: `${STATUS_LABELS[s]} (${byStatus[s] ?? 0})` }))}
        />
        <SelectField
          name="payment"
          label="Payment"
          placeholder="Any"
          defaultValue={query.payment ?? ''}
          options={[
            { value: 'paid', label: 'Paid' },
            { value: 'unpaid', label: 'Not paid' },
            { value: 'refunded', label: 'Refunded (any amount)' },
            { value: 'failed', label: 'Had a failed attempt' },
          ]}
        />
        <TextField name="place" label="State or pincode" defaultValue={query.place ?? ''} placeholder="Karnataka or 560001" maxLength={60} />
        <TextField name="from" label="Placed from" type="date" defaultValue={query.from ?? ''} />
        <TextField name="to" label="Placed to" type="date" defaultValue={query.to ?? ''} />
        <div className={adminStyles.filterActions}>
          <Button type="submit">Apply</Button>
          {filtered && <Link href="/admin/orders">Clear</Link>}
        </div>
      </form>

      <DataTable
        caption="Orders"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={total}
        page={query.page}
        pageSize={ORDERS_PAGE_SIZE}
        sort={query.sort}
        dir={query.dir}
        basePath="/admin/orders"
        params={params}
        searchPlaceholder="Order number, email, phone, name, invoice or AWB"
        empty={<EmptyState title={filtered ? 'No orders match' : 'No orders yet'} description={filtered ? 'Try other filters.' : 'Orders appear here as soon as customers check out.'} />}
      />
      <p className={adminStyles.muted} style={{ fontSize: 13, marginTop: 12 }}>
        Dates are India time. The CSV export uses the same filters (up to 10,000 orders) and is recorded in the audit log.
      </p>
    </>
  );
}
