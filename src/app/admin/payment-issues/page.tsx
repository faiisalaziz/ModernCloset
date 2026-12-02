import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, type Column, type SearchParams } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import { Button } from '@/components/admin/Fields';
import { db } from '@/lib/db';
import { formatINR } from '@/lib/money';
import { requirePermission } from '@/server/auth/session';
import styles from '../admin.module.css';
import { PageHeader } from '../PageHeader';
import { resolvePaymentIssueAction } from './actions';

export const metadata: Metadata = { title: 'Payment issues' };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

const KIND_LABELS: Record<string, string> = {
  AMOUNT_MISMATCH: 'Amount or order mismatch',
  UNKNOWN_ORDER: 'Unknown order',
  LATE_PAYMENT_REFUNDED: 'Late payment refunded',
  REFUND_FAILED: 'Refund failed',
  CAPTURE_FAILED: 'Capture failed',
  DUPLICATE_PAYMENT: 'Paid twice (refunded)',
};

async function load(showAll: boolean) {
  return db.paymentIssue.findMany({
    where: showAll ? {} : { resolvedAt: null },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { order: { select: { orderNumber: true } } },
  });
}
type Row = Awaited<ReturnType<typeof load>>[number];

export default async function PaymentIssuesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('orders.manage', { redirect: true });
  const raw = await searchParams;
  const showAll = raw.show === 'all';
  const rows = await load(showAll);
  const params: SearchParams = showAll ? { show: 'all' } : {};

  const columns: Column<Row>[] = [
    { key: 'createdAt', header: 'When', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{when.format(r.createdAt)}</span> },
    { key: 'kind', header: 'Problem', render: (r) => <span className={styles.badge}>{KIND_LABELS[r.kind] ?? r.kind}</span> },
    { key: 'order', header: 'Order', render: (r) => (r.order ? <span className={styles.mono}>{r.order.orderNumber}</span> : <span className={styles.muted}>—</span>) },
    {
      key: 'amounts',
      header: 'Expected / received',
      render: (r) => (
        <span style={{ whiteSpace: 'nowrap' }}>
          {r.expectedAmount !== null ? formatINR(r.expectedAmount) : '—'} / {r.receivedAmount !== null ? formatINR(r.receivedAmount) : '—'}
        </span>
      ),
    },
    {
      key: 'razorpay',
      header: 'Razorpay',
      render: (r) => (
        <span className={styles.mono} style={{ fontSize: 12 }}>
          {r.razorpayOrderId ?? '—'}
          <br />
          {r.razorpayPaymentId ?? ''}
        </span>
      ),
    },
    { key: 'message', header: 'What happened', render: (r) => <span style={{ fontSize: 13 }}>{r.message}</span> },
    {
      key: 'actions',
      header: '',
      render: (r) =>
        r.resolvedAt ? (
          <span className={styles.muted}>Resolved {when.format(r.resolvedAt)}</span>
        ) : (
          <form action={resolvePaymentIssueAction}>
            <input type="hidden" name="id" value={r.id} />
            <Button type="submit" variant="secondary">
              Mark resolved
            </Button>
          </form>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Payment issues"
        description={
          <>
            Payments that need a person: amounts that didn’t match, unknown orders, late payments that were refunded and failed refunds. Look them up in the Razorpay dashboard (test mode).{' '}
            {showAll ? <Link href="/admin/payment-issues">Show open only</Link> : <Link href="/admin/payment-issues?show=all">Show resolved too</Link>}
          </>
        }
      />
      <DataTable
        caption="Payment issues"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={rows.length}
        page={1}
        pageSize={Math.max(rows.length, 1)}
        basePath="/admin/payment-issues"
        params={params}
        empty={<EmptyState title={showAll ? 'No payment issues yet' : 'Nothing to review'} description="Problems with payments will appear here." />}
      />
    </>
  );
}
