import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, type Column } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import { Button } from '@/components/admin/Fields';
import { formatINR } from '@/lib/money';
import { requirePermission } from '@/server/auth/session';
import { listCoupons } from '@/server/coupons/admin';
import adminStyles from '../admin.module.css';
import { PageHeader } from '../PageHeader';
import { toggleCouponAction } from './actions';
import styles from './coupons.module.css';

export const metadata: Metadata = { title: 'Coupons' };

const day = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
type Row = Awaited<ReturnType<typeof listCoupons>>[number];

export default async function CouponsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('coupons.manage', { redirect: true });
  const showArchived = (await searchParams).archived === '1';
  const rows = await listCoupons({ showArchived });

  const columns: Column<Row>[] = [
    {
      key: 'code',
      header: 'Code',
      render: (r) => (
        <span>
          <Link href={`/admin/coupons/${r.id}`} className={styles.code} style={{ textDecoration: 'underline' }}>
            {r.code}
          </Link>
          {r.description && <small style={{ display: 'block', color: 'var(--mute)' }}>{r.description}</small>}
        </span>
      ),
    },
    {
      key: 'discount',
      header: 'Discount',
      render: (r) => (
        <span>
          {r.type === 'PERCENT' ? `${r.value / 100}% off` : `${formatINR(r.value)} off`}
          {r.maxDiscount !== null && <small style={{ display: 'block', color: 'var(--mute)' }}>up to {formatINR(r.maxDiscount)}</small>}
          {r.minOrderTotal > 0 && <small style={{ display: 'block', color: 'var(--mute)' }}>min. order {formatINR(r.minOrderTotal)}</small>}
        </span>
      ),
    },
    {
      key: 'scope',
      header: 'Applies to',
      render: (r) =>
        r._count.categories || r._count.products ? `${r._count.categories} categor${r._count.categories === 1 ? 'y' : 'ies'}, ${r._count.products} product${r._count.products === 1 ? '' : 's'}` : 'Everything',
    },
    {
      key: 'dates',
      header: 'Valid',
      render: (r) => (
        <span style={{ fontSize: 13 }}>
          {r.startsAt ? day.format(r.startsAt) : 'Now'} – {r.endsAt ? day.format(r.endsAt) : 'no end'}
        </span>
      ),
    },
    {
      key: 'usage',
      header: 'Used',
      render: (r) => (
        <span>
          {r.used}
          {r.usageLimit !== null ? ` / ${r.usageLimit}` : ''}
          {r.reserved > 0 && <small style={{ display: 'block', color: 'var(--mute)' }}>+{r.reserved} held</small>}
          {r.perUserLimit !== null && <small style={{ display: 'block', color: 'var(--mute)' }}>{r.perUserLimit} per customer</small>}
          {r.firstOrderOnly && <small style={{ display: 'block', color: 'var(--mute)' }}>first order only</small>}
        </span>
      ),
    },
    { key: 'state', header: 'Status', render: (r) => <span className={`${styles.pill} ${styles[`pill_${r.state.split(' ')[0]}`]}`}>{r.state}</span> },
    {
      key: 'actions',
      header: '',
      render: (r) =>
        r.archivedAt ? null : (
          <form action={toggleCouponAction}>
            <input type="hidden" name="id" value={r.id} />
            <input type="hidden" name="active" value={String(!r.isActive)} />
            <Button type="submit" variant="secondary">
              {r.isActive ? 'Pause' : 'Resume'}
            </Button>
          </form>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Coupons"
        description="Discount codes. Every rule is checked on the server in the bag, at checkout and when the order is placed. A use counts once the order is paid; unpaid orders hold one meanwhile."
        actions={
          <Link href="/admin/coupons/new" className="btn btn--solid">
            + New coupon
          </Link>
        }
      />
      <p style={{ margin: '0 0 12px', fontSize: 14 }}>
        <Link href={showArchived ? '/admin/coupons' : '/admin/coupons?archived=1'} className={adminStyles.muted} style={{ textDecoration: 'underline' }}>
          {showArchived ? 'Hide archived coupons' : 'Show archived coupons'}
        </Link>
      </p>
      <DataTable
        caption="Coupons"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={rows.length}
        page={1}
        pageSize={Math.max(rows.length, 1)}
        basePath="/admin/coupons"
        params={showArchived ? { archived: '1' } : {}}
        empty={<EmptyState title="No coupons yet" description="Create a code such as WELCOME10 for 10% off a first order." action={<Link href="/admin/coupons/new">Create a coupon</Link>} />}
      />
    </>
  );
}
