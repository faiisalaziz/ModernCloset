import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, hrefWith, type Column } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import { can } from '@/lib/permissions';
import { CUSTOMERS_PAGE_SIZE, listCustomers, parseCustomerQuery } from '@/server/admin/customers';
import { requirePermission } from '@/server/auth/session';
import { PageHeader } from '../PageHeader';
import styles from '../orders/orders.module.css';
import { BlockButton } from './BlockButton';

export const metadata: Metadata = { title: 'Customers' };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' });
type Row = Awaited<ReturnType<typeof listCustomers>>['rows'][number];

const TABS = [
  { value: 'all', label: 'All' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'staff', label: 'Staff & admins' },
] as const;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requirePermission('customers.view', { redirect: true });
  const query = parseCustomerQuery(await searchParams);
  const { rows, total } = await listCustomers(query);
  const canBlock = can(me, 'customers.block');
  const params = { q: query.q, status: query.status, page: String(query.page) };

  const columns: Column<Row>[] = [
    {
      key: 'who',
      header: 'Customer',
      render: (r) => (
        <div style={{ minWidth: 200 }}>
          <b>{r.name ?? '—'}</b>
          <br />
          <span style={{ overflowWrap: 'anywhere' }}>{r.email}</span>
          {r.phone && (
            <>
              <br />
              {r.phone}
            </>
          )}
        </div>
      ),
    },
    { key: 'role', header: 'Role', render: (r) => (r.role === 'CUSTOMER' ? 'Customer' : r.role === 'STAFF' ? 'Staff' : 'Admin') },
    { key: 'joined', header: 'Joined', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{when.format(r.createdAt)}</span> },
    {
      key: 'orders',
      header: 'Orders',
      render: (r) =>
        r._count.orders > 0 && can(me, 'orders.manage') ? (
          <Link href={hrefWith('/admin/orders', {}, { q: r.email })} style={{ textDecoration: 'underline' }}>
            {r._count.orders}
          </Link>
        ) : (
          r._count.orders
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (r.isBlocked ? <b style={{ color: '#a3261a' }}>Blocked</b> : r.emailVerified ? 'Active' : 'Email not verified'),
    },
    ...(canBlock ? [{ key: 'actions', header: '', render: (r: Row) => <BlockButton userId={r.id} email={r.email} blocked={r.isBlocked} isSelf={r.id === me.id} /> }] : []),
  ];

  return (
    <>
      <PageHeader
        title="Customers"
        description={
          canBlock
            ? 'Accounts, newest first. Blocking logs the person out everywhere and stops them logging in or ordering (also as a guest); every change is in the audit log.'
            : 'Accounts, newest first.'
        }
      />
      <nav className={styles.tabs} aria-label="Customers by status">
        {TABS.map((t) => (
          <Link key={t.value} href={hrefWith('/admin/customers', { q: query.q }, { status: t.value })} aria-current={query.status === t.value ? 'page' : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>
      <DataTable
        caption="Customers"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={total}
        page={query.page}
        pageSize={CUSTOMERS_PAGE_SIZE}
        basePath="/admin/customers"
        params={params}
        searchPlaceholder="Search name, email or phone"
        empty={<EmptyState title="No accounts found" description={query.q ? 'Try a different search.' : 'Customers appear here when they sign up.'} />}
      />
    </>
  );
}
