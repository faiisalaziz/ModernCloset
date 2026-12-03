/* eslint-disable @next/next/no-img-element -- Cloudinary already resizes these */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { imageUrl } from '@/lib/catalog/image-rules';
import { formatINR } from '@/lib/money';
import { can } from '@/lib/permissions';
import { returnDeadline } from '@/lib/returns/rules';
import { requirePermission } from '@/server/auth/session';
import { getReturn, newRefundKey, returnRefundAmount } from '@/server/returns/admin';
import { db } from '@/lib/db';
import { getSettings } from '@/server/settings';
import adminStyles from '../../admin.module.css';
import { PageHeader } from '../../PageHeader';
import styles from '../../orders/orders.module.css';
import { StatusBadge } from '../../orders/StatusBadge';
import { ApproveForm, CloseForm, ReceiveForm, RefundForm, RejectForm, SwitchToRefundForm } from '../ReturnPanels';
import { ReturnStatusBadge } from '../ReturnStatusBadge';

export const metadata: Metadata = { title: 'Return', robots: { index: false } };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

export default async function ReturnDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission('returns.manage', { redirect: true });
  const { id } = await params;
  const r = /^[a-z0-9]{1,40}$/i.test(id) ? await getReturn(id) : null;
  if (!r) notFound();
  const settings = await getSettings();
  const reason = settings['returns.reasons'].find((x) => x.code === r.reason)?.label ?? r.reason;
  const addr = r.order.shippingAddress as { fullName?: string; line1?: string; line2?: string | null; city?: string; state?: string; pincode?: string; phone?: string } | null;
  const canRefund = can(user, 'refunds.issue');
  const amount = r.type === 'REFUND' && r.status === 'RECEIVED' ? await returnRefundAmount(db, r.id) : null;
  const deadline = r.order.deliveredAt ? returnDeadline(r.order.deliveredAt, settings['returns.windowDays']) : null;
  const value = r.items.reduce((s, i) => s + i.value, 0);

  return (
    <>
      <p style={{ margin: '0 0 8px' }}>
        <Link href="/admin/returns" style={{ fontSize: 14, textDecoration: 'underline' }}>
          ← All returns
        </Link>
      </p>
      <PageHeader title={r.number} />
      <div className={styles.meta}>
        <ReturnStatusBadge status={r.status} />
        <span>{r.type === 'EXCHANGE' ? 'Size exchange' : 'Refund'}</span>
        <span>· Requested {when.format(r.createdAt)}</span>
        <span>
          · Order{' '}
          <Link href={`/admin/orders/${r.order.orderNumber}`} style={{ textDecoration: 'underline' }}>
            {r.order.orderNumber}
          </Link>{' '}
          <StatusBadge status={r.order.status} />
        </span>
      </div>

      <div className={styles.layout}>
        <div className={styles.col}>
          <section className={styles.panel} aria-labelledby="r-items">
            <h2 id="r-items">Items</h2>
            <div className={styles.tableWrap}>
              <table className={styles.items}>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className={styles.num}>Qty</th>
                    <th className={styles.num}>Paid value</th>
                    <th>{r.type === 'EXCHANGE' ? 'Exchange for' : 'Outcome'}</th>
                  </tr>
                </thead>
                <tbody>
                  {r.items.map((i) => (
                    <tr key={i.id}>
                      <td>
                        {i.orderItem.productName}
                        <small style={{ display: 'block', color: 'var(--mute)' }}>
                          {i.orderItem.colorName} · {i.orderItem.size} · <span className={adminStyles.mono}>{i.orderItem.sku}</span>
                        </small>
                      </td>
                      <td className={styles.num}>{i.quantity}</td>
                      <td className={styles.num}>
                        {formatINR(i.value)}
                        <small style={{ display: 'block', color: 'var(--mute)' }}>GST {formatINR(i.cgstAmount + i.sgstAmount + i.igstAmount)}</small>
                      </td>
                      <td>
                        {i.exchangeVariant ? `${i.exchangeVariant.color.name} · ${i.exchangeVariant.size}` : null}
                        {i.outcome && (
                          <small style={{ display: 'block' }}>
                            {i.outcome === 'RESTOCK' ? 'Back in stock' : 'Written off'}
                            {i.inspectionNote ? ` · ${i.inspectionNote}` : ''}
                          </small>
                        )}
                        {!i.exchangeVariant && !i.outcome && '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={styles.hint} style={{ marginTop: 10 }}>
              Paid value: what the customer paid for these units, after any coupon, GST included. Total {formatINR(value)}.
            </p>
          </section>

          <section className={styles.panel} aria-labelledby="r-why">
            <h2 id="r-why">Customer’s request</h2>
            <div className={styles.kv}>
              <span>
                <b>Reason:</b> {reason}
              </span>
              {r.customerNote && <span className={styles.note}>{r.customerNote}</span>}
              {deadline && <small>Window: delivered {when.format(r.order.deliveredAt!)}, open until {when.format(new Date(deadline.getTime() - 1000))}</small>}
            </div>
            {r.photos.length > 0 && (
              <div className={adminStyles.row} style={{ marginTop: 12 }}>
                {r.photos.map((p) => (
                  <a key={p.id} href={p.url} target="_blank" rel="noopener noreferrer">
                    <img src={imageUrl(p.url, 'w_200,h_250,c_fill')} alt="Customer photo" width={100} height={125} style={{ objectFit: 'cover', borderRadius: 8 }} />
                  </a>
                ))}
              </div>
            )}
          </section>

          <section className={styles.panel} aria-labelledby="r-customer">
            <h2 id="r-customer">Customer</h2>
            <div className={styles.kv}>
              <b>{addr?.fullName}</b>
              <span>{[addr?.line1, addr?.line2].filter(Boolean).join(', ')}</span>
              <span>
                {addr?.city}, {addr?.state} {addr?.pincode}
              </span>
              <span>
                {r.order.phone} · {r.order.email}
              </span>
            </div>
          </section>
        </div>

        <div className={styles.col}>
          <section className={styles.panel} aria-labelledby="r-next">
            <h2 id="r-next">Next step</h2>
            {r.status === 'REQUESTED' && (
              <div className={styles.list}>
                <ApproveForm id={r.id} exchange={r.type === 'EXCHANGE'} />
                {r.type === 'EXCHANGE' && <SwitchToRefundForm id={r.id} />}
                <RejectForm id={r.id} />
              </div>
            )}
            {r.status === 'APPROVED' && (
              <div className={styles.list}>
                <p className={styles.hint}>
                  {r.method === 'PICKUP' ? `Pickup${r.courierName ? ` with ${r.courierName}` : ''}${r.trackingNumber ? ` · AWB ${r.trackingNumber}` : ''}.` : 'The customer is sending it to us.'} When it arrives, check each item and record the result.
                </p>
                <ReceiveForm id={r.id} items={r.items.map((i) => ({ id: i.id, label: `${i.orderItem.productName} (${i.orderItem.colorName} · ${i.orderItem.size}) × ${i.quantity}` }))} />
                {r.type === 'EXCHANGE' && <SwitchToRefundForm id={r.id} />}
                <RejectForm id={r.id} />
              </div>
            )}
            {r.status === 'RECEIVED' && r.type === 'REFUND' && amount && (
              <div className={styles.list}>
                <p className={styles.hint}>
                  Items {formatINR(amount.items)}
                  {amount.shipping ? ` + shipping ${formatINR(amount.shipping)}` : ''}.
                  {!settings['returns.refundShipping'] && r.order.shippingTotal > 0 ? ' Shipping isn’t refunded (Settings).' : ''}
                </p>
                {canRefund ? <RefundForm id={r.id} amountText={formatINR(amount.total)} idempotencyKey={newRefundKey()} /> : <p className={styles.hint}>An admin needs to issue the refund.</p>}
                {r.refund && r.refund.status === 'PENDING' && <p className={styles.hint}>Refund in progress at Razorpay.</p>}
              </div>
            )}
            {r.status === 'EXCHANGED' && r.exchangeOrder && (
              <div className={styles.list}>
                <p>
                  Replacement order{' '}
                  <Link href={`/admin/orders/${r.exchangeOrder.orderNumber}`} style={{ textDecoration: 'underline' }}>
                    {r.exchangeOrder.orderNumber}
                  </Link>{' '}
                  <StatusBadge status={r.exchangeOrder.status} />. Ship it from the order page; close this return once it’s delivered.
                </p>
                <CloseForm id={r.id} />
              </div>
            )}
            {r.status === 'REFUNDED' && (
              <div className={styles.list}>
                <p>
                  Refunded {r.refundAmount ? formatINR(r.refundAmount) : ''}
                  {r.refundShipping ? ' (shipping included)' : ''}
                  {r.refund?.razorpayRefundId ? ` · ${r.refund.razorpayRefundId}` : ''}.
                </p>
                <CloseForm id={r.id} />
              </div>
            )}
            {r.status === 'REJECTED' && <p>Rejected: {r.rejectReason}</p>}
            {r.status === 'CLOSED' && <p>Closed.</p>}
            {r.decidedBy && (
              <small className={adminStyles.muted}>
                Decided by {r.decidedBy.name ?? r.decidedBy.email}
                {r.decidedAt ? ` · ${when.format(r.decidedAt)}` : ''}
              </small>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
