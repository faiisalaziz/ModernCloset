/* eslint-disable @next/next/no-img-element -- Cloudinary already resizes and optimises these */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { imageUrl } from '@/lib/catalog/image-rules';
import { formatINR, paiseToRupeesInput } from '@/lib/money';
import { STATUS_LABELS, staffTransitionsFrom } from '@/lib/orders/status';
import { can } from '@/lib/permissions';
import { trackingLink } from '@/lib/shipping/couriers';
import { requirePermission } from '@/server/auth/session';
import { addressOf, getAdminOrder } from '@/server/orders/admin';
import { refundableFor } from '@/server/payments/admin-refund';
import { db } from '@/lib/db';
import adminStyles from '../../admin.module.css';
import { PageHeader } from '../../PageHeader';
import { NoteForm, RefundForm, RefundRequestActions, StatusPanel, TrackingForm } from '../OrderPanels';
import styles from '../orders.module.css';
import { StatusBadge } from '../StatusBadge';

export const metadata: Metadata = { title: 'Order', robots: { index: false } };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const pct = (bps: number) => `${bps / 100}%`;
const who = (u: { name: string | null; email: string } | null) => (u ? (u.name ?? u.email) : 'System');

export default async function AdminOrderPage({ params }: { params: Promise<{ orderNumber: string }> }) {
  const user = await requirePermission('orders.manage', { redirect: true });
  const { orderNumber } = await params;
  const order = await getAdminOrder(orderNumber);
  if (!order) notFound();

  const refundable = await refundableFor(db, order.id);
  const canRefund = can(user, 'refunds.issue');
  const transitions = staffTransitionsFrom(order.status)
    .filter((t) => can(user, t.permission))
    .map((t) => ({ to: t.to, label: t.label, needsTracking: t.needsTracking }));
  const ship = addressOf(order.shippingAddress);
  const intra = order.igstTotal === 0;
  const refunded = order.refunds.filter((r) => r.status === 'PROCESSED').reduce((s, r) => s + r.amount, 0);
  const pendingRefunds = order.refunds.filter((r) => r.status === 'PENDING').reduce((s, r) => s + r.amount, 0);
  const paid = order.payments.some((p) => p.status === 'CAPTURED' || p.status === 'REFUNDED');
  const openRequests = order.refundRequests.filter((r) => r.status === 'REQUESTED' || r.status === 'APPROVED');
  const track = trackingLink(order.courierName, order.trackingNumber);
  const missingHsn = order.items.some((i) => !i.hsnCode);

  return (
    <>
      <p style={{ margin: '0 0 8px' }}>
        <Link href="/admin/orders" style={{ fontSize: 14, textDecoration: 'underline' }}>
          ← All orders
        </Link>
      </p>
      <PageHeader
        title={order.orderNumber}
        actions={
          <div className={styles.actions}>
            <Link href={`/admin/orders/${order.orderNumber}/packing-slip`} className="btn">
              Packing slip
            </Link>
            {order.invoice && (
              <a href={`/api/admin/orders/${order.orderNumber}/invoice`} className="btn" download>
                Invoice PDF
              </a>
            )}
          </div>
        }
      />
      <div className={styles.meta}>
        <StatusBadge status={order.status} />
        <span>Placed {when.format(order.placedAt)}</span>
        {order.invoice && <span>· Invoice {order.invoice.invoiceNumber}</span>}
        {order.cancelReason && <span>· Cancel reason: {order.cancelReason.toLowerCase()}</span>}
        {order.exchangeFor && (
          <span>
            · Replacement for{' '}
            <Link href={`/admin/returns/${order.exchangeFor.id}`} style={{ textDecoration: 'underline' }}>
              {order.exchangeFor.number}
            </Link>{' '}
            (order {order.exchangeFor.order.orderNumber}), no charge
          </span>
        )}
        {order.returns.map((r) => (
          <span key={r.id}>
            ·{' '}
            <Link href={`/admin/returns/${r.id}`} style={{ textDecoration: 'underline' }}>
              {r.number}
            </Link>{' '}
            ({r.type === 'EXCHANGE' ? 'exchange' : 'return'}, {r.status.toLowerCase()})
          </span>
        ))}
      </div>

      {order.paymentIssues.length > 0 && (
        <p className={adminStyles.alert} role="status">
          This order has {order.paymentIssues.length} open payment issue{order.paymentIssues.length === 1 ? '' : 's'}: {order.paymentIssues.map((i) => i.message).join(' ')}{' '}
          <Link href="/admin/payment-issues">Payment issues</Link>
        </p>
      )}
      {missingHsn && order.invoice && (
        <p className={adminStyles.alert} role="status">
          Some lines have no HSN code (the product had none when this order was placed), so the invoice shows “-” for them.
        </p>
      )}

      <div className={styles.layout}>
        <div className={styles.col}>
          <section className={styles.panel} aria-labelledby="o-items">
            <h2 id="o-items">Items</h2>
            <div className={styles.tableWrap}>
              <table className={styles.items}>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>HSN</th>
                    <th className={styles.num}>Qty</th>
                    <th className={styles.num}>Price</th>
                    <th className={styles.num}>GST</th>
                    <th className={styles.num}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <div className={styles.itemName}>
                          {i.imageUrl ? <img src={imageUrl(i.imageUrl, 'w_88,h_110,c_fill')} alt="" className={styles.thumb} /> : <span className={styles.thumb} />}
                          <span>
                            {i.productName}
                            <small>
                              {i.colorName} · {i.size} · <span className={adminStyles.mono}>{i.sku}</span>
                            </small>
                          </span>
                        </div>
                      </td>
                      <td>{i.hsnCode ?? '—'}</td>
                      <td className={styles.num}>{i.quantity}</td>
                      <td className={styles.num}>{formatINR(i.unitPrice)}</td>
                      <td className={styles.num}>
                        {pct(i.gstRate)}
                        <br />
                        <small className={adminStyles.muted}>{formatINR(i.gstAmount)}</small>
                      </td>
                      <td className={styles.num}>
                        {formatINR(i.lineTotal)}
                        {i.discountAmount > 0 && (
                          <>
                            <br />
                            <small className={adminStyles.muted}>− {formatINR(i.discountAmount)} coupon</small>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={styles.sums}>
              <div>
                <span>Subtotal</span>
                <span>{formatINR(order.subtotal)}</span>
              </div>
              {order.discountTotal > 0 && (
                <div>
                  <span>Coupon {order.couponCode}</span>
                  <span>− {formatINR(order.discountTotal)}</span>
                </div>
              )}
              <div>
                <span>Shipping</span>
                <span>{order.shippingTotal ? formatINR(order.shippingTotal) : 'Free'}</span>
              </div>
              {intra ? (
                <>
                  <div>
                    <span>CGST {order.pricesIncludeGst ? '(incl.)' : ''}</span>
                    <span>{formatINR(order.cgstTotal)}</span>
                  </div>
                  <div>
                    <span>SGST {order.pricesIncludeGst ? '(incl.)' : ''}</span>
                    <span>{formatINR(order.sgstTotal)}</span>
                  </div>
                </>
              ) : (
                <div>
                  <span>IGST {order.pricesIncludeGst ? '(incl.)' : ''}</span>
                  <span>{formatINR(order.igstTotal)}</span>
                </div>
              )}
              <div className={styles.grand}>
                <span>Total</span>
                <span>{formatINR(order.grandTotal)}</span>
              </div>
              {(refunded > 0 || pendingRefunds > 0) && (
                <>
                  <div>
                    <span>Refunded</span>
                    <span>−{formatINR(refunded)}</span>
                  </div>
                  {pendingRefunds > 0 && (
                    <div className={adminStyles.muted}>
                      <span>Refund in progress</span>
                      <span>−{formatINR(pendingRefunds)}</span>
                    </div>
                  )}
                  <div>
                    <span>Net received</span>
                    <span>{formatINR(order.grandTotal - refunded)}</span>
                  </div>
                </>
              )}
            </div>
            <p className={styles.hint} style={{ marginTop: 10 }}>
              Place of supply: {order.placeOfSupply ?? '—'} · {intra ? 'CGST + SGST (same state)' : 'IGST (other state)'}
            </p>
          </section>

          <section className={styles.panel} aria-labelledby="o-customer">
            <h2 id="o-customer">Customer and delivery</h2>
            <div className={styles.kv}>
              <b>{ship.fullName}</b>
              <span>{[ship.line1, ship.line2, ship.landmark].filter(Boolean).join(', ')}</span>
              <span>
                {ship.city}, {ship.state} {ship.pincode}
              </span>
              <span>Phone: {ship.phone ?? order.phone}</span>
              <span>Email: {order.email}</span>
              <small>
                {order.user ? (order.user.deletedAt ? 'Account deleted' : `Account: ${order.user.name ?? order.user.email}`) : 'Guest checkout'} · contact phone {order.phone}
              </small>
            </div>
          </section>

          <section className={styles.panel} aria-labelledby="o-payments">
            <h2 id="o-payments">Payments and refunds</h2>
            {order.payments.length === 0 ? (
              <p className={styles.hint}>No payment attempts yet.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.items}>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Status</th>
                      <th>Method</th>
                      <th>Razorpay</th>
                      <th className={styles.num}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.payments.map((p) => (
                      <tr key={p.id}>
                        <td>{when.format(p.capturedAt ?? p.createdAt)}</td>
                        <td>
                          {p.status.toLowerCase()}
                          {p.errorDescription && p.status === 'FAILED' && <small className={adminStyles.muted}> · {p.errorDescription}</small>}
                        </td>
                        <td>{p.method ?? '—'}</td>
                        <td className={adminStyles.mono}>{p.razorpayPaymentId ?? p.razorpayOrderId ?? '—'}</td>
                        <td className={styles.num}>{formatINR(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {order.refunds.length > 0 && (
              <>
                <h3>Refunds</h3>
                <div className={styles.tableWrap}>
                  <table className={styles.items}>
                    <tbody>
                      {order.refunds.map((r) => (
                        <tr key={r.id}>
                          <td>{when.format(r.createdAt)}</td>
                          <td>{r.status.toLowerCase()}</td>
                          <td>
                            {r.reason ?? '—'}
                            <small className={adminStyles.muted}> · {r.createdBy ? who(r.createdBy) : 'automatic'}</small>
                          </td>
                          <td className={adminStyles.mono}>{r.razorpayRefundId ?? '—'}</td>
                          <td className={styles.num}>{formatINR(r.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section className={styles.panel} aria-labelledby="o-history">
            <h2 id="o-history">History</h2>
            <ol className={styles.timeline}>
              {order.statusHistory.map((h) => (
                <li key={h.id}>
                  {h.fromStatus ? `${STATUS_LABELS[h.fromStatus]} → ` : ''}
                  <b>{STATUS_LABELS[h.toStatus]}</b>
                  {h.note && <> · {h.note}</>}
                  <small>
                    {when.format(h.createdAt)} · {who(h.changedBy)}
                  </small>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className={styles.col}>
          <section className={styles.panel} aria-labelledby="o-status">
            <h2 id="o-status">Status</h2>
            <StatusPanel orderNumber={order.orderNumber} status={order.status} transitions={transitions} paid={paid} canRefund={canRefund} />
            {order.trackingNumber && (
              <>
                <h3>Shipment</h3>
                <div className={styles.kv}>
                  <span>
                    {order.courierName} · <b>{order.trackingNumber}</b>
                  </span>
                  {track && (
                    <a href={track.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>
                      Track on {track.name}
                    </a>
                  )}
                  {order.shippedAt && <small>Shipped {when.format(order.shippedAt)}</small>}
                </div>
                {['SHIPPED', 'DELIVERED', 'RETURN_REQUESTED'].includes(order.status) && (
                  <div style={{ marginTop: 10 }}>
                    <TrackingForm orderNumber={order.orderNumber} courierName={order.courierName ?? ''} trackingNumber={order.trackingNumber} />
                  </div>
                )}
              </>
            )}
          </section>

          <section className={styles.panel} aria-labelledby="o-refund">
            <h2 id="o-refund">Refund</h2>
            <p className={styles.hint} style={{ marginBottom: 12 }}>
              {paid ? `Refundable: ${formatINR(refundable.total)} of ${formatINR(refundable.payments.reduce((s, p) => s + p.captured, 0))} paid.` : 'Nothing has been paid on this order.'}
            </p>
            {openRequests.map((r) => (
              <div key={r.id} className={styles.note} style={{ marginBottom: 12 }}>
                <b>Refund requested: {formatINR(r.amount)}</b>
                {r.reason && <div>{r.reason}</div>}
                <small>
                  {when.format(r.createdAt)} · by {who(r.requestedBy)}
                </small>
                {canRefund && r.status === 'REQUESTED' && refundable.total > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <RefundRequestActions orderNumber={order.orderNumber} requestId={r.id} amount={paiseToRupeesInput(Math.min(r.amount, refundable.total))} />
                  </div>
                )}
                {!canRefund && <small>An admin needs to approve this refund.</small>}
              </div>
            ))}
            {canRefund && refundable.total > 0 && <RefundForm orderNumber={order.orderNumber} refundable={paiseToRupeesInput(refundable.total)} refundableText={formatINR(refundable.total)} />}
            {!canRefund && paid && openRequests.length === 0 && <p className={styles.hint}>Only admins can issue refunds.</p>}
          </section>

          <section className={styles.panel} aria-labelledby="o-notes">
            <h2 id="o-notes">Internal notes</h2>
            <NoteForm orderNumber={order.orderNumber} />
            <div className={styles.list} style={{ marginTop: 14 }}>
              {order.internalNotes.map((n) => (
                <div key={n.id} className={styles.note}>
                  {n.body}
                  <small>
                    {who(n.author)} · {when.format(n.createdAt)}
                  </small>
                </div>
              ))}
              {order.internalNotes.length === 0 && <p className={styles.hint}>No notes yet. Customers never see these.</p>}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
