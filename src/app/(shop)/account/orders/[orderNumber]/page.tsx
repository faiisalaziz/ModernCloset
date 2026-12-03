/* eslint-disable @next/next/no-img-element -- small thumbnails already resized by Cloudinary */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import styles from '@/components/account/account.module.css';
import co from '@/components/checkout/checkout.module.css';
import { CancelOrder } from '@/components/account/CancelOrder';
import { statusClass, statusLabel } from '@/components/account/OrderList';
import { PayButton } from '@/components/checkout/PayButton';
import { imageUrl } from '@/lib/catalog/image-rules';
import { isCloudinaryUrl } from '@/lib/catalog/cloudinary-loader';
import { formatINR } from '@/lib/money';
import { customerCanCancel } from '@/lib/orders/cancel-rules';
import { STATUS_LABELS } from '@/lib/orders/status';
import { trackingLink } from '@/lib/shipping/couriers';
import { requireUser } from '@/server/auth/session';
import { getMyOrder } from '@/server/account/orders';
import { OrderReturns } from '@/components/returns/OrderReturns';
import { returnOptions } from '@/server/returns/returns';

export const metadata: Metadata = { title: 'Order details', robots: { index: false, follow: false } };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
type Snapshot = { fullName: string; phone: string; line1: string; line2?: string | null; landmark?: string | null; city: string; state: string; pincode: string };
const METHOD: Record<string, string> = { upi: 'UPI', card: 'Card', netbanking: 'Netbanking', wallet: 'Wallet', emi: 'EMI', paylater: 'Pay later' };

export default async function MyOrderPage({ params }: { params: Promise<{ orderNumber: string }> }) {
  const user = await requireUser({ redirect: true });
  const { orderNumber } = await params;
  const order = await getMyOrder(user.id, orderNumber); // includes userId: another customer's order is "not found"
  if (!order) notFound();

  const address = order.shippingAddress as Snapshot;
  const expired = order.status === 'PENDING' && !!order.expiresAt && order.expiresAt <= new Date();
  const paid = order.payments.find((p) => p.status === 'CAPTURED' || p.status === 'REFUNDED');
  const lastFailure = order.payments.find((p) => p.status === 'FAILED' && p.errorDescription)?.errorDescription ?? null;
  const intra = order.igstTotal === 0 && order.taxTotal > 0;
  const track = trackingLink(order.courierName, order.trackingNumber);
  const refundRequest = order.refundRequests[0];
  const canCancel = customerCanCancel(order.status) && !expired;
  const returns = await returnOptions(order.orderNumber, { userId: user.id, token: null });

  return (
    <>
      <p className={styles.hint} style={{ marginBottom: 8 }}>
        <Link href="/account/orders">← All orders</Link>
      </p>
      <h1 className={styles.title}>{order.orderNumber}</h1>
      <p className={styles.lede}>
        Placed {when.format(order.placedAt)} · <span className={`${styles.status} ${statusClass(order.status)}`}>{statusLabel(order)}</span>
      </p>

      {order.status === 'PENDING' && !expired && (
        <section className={co.next} aria-labelledby="pay" style={{ marginBottom: 18 }}>
          <h2 id="pay">Pay to confirm your order</h2>
          <p>Your items are reserved until {when.format(order.expiresAt!)}.</p>
          <PayButton orderNumber={order.orderNumber} token={null} amount={order.grandTotal} expiresAtLabel={when.format(order.expiresAt!)} lastFailure={lastFailure} />
        </section>
      )}
      {refundRequest && (
        <div className={styles.section} role="status" style={{ background: '#fff4d6', borderColor: '#e0b84a' }}>
          <b>Refund {refundRequest.status === 'REQUESTED' ? 'requested' : refundRequest.status.toLowerCase()}:</b> {formatINR(refundRequest.amount)}.{' '}
          {refundRequest.status === 'REQUESTED' ? 'Our team will check it shortly; we’ll email you once it’s on its way.' : ''}
        </div>
      )}

      <div className={co.layout} style={{ marginTop: 0 }}>
        <div>
          <section className={styles.section} aria-labelledby="items">
            <div className={styles.sectionHead}>
              <h2 id="items">Items</h2>
            </div>
            <ul className={co.items}>
              {order.items.map((it) => (
                <li key={it.id} className={co.item}>
                  {it.imageUrl ? <img src={isCloudinaryUrl(it.imageUrl) ? imageUrl(it.imageUrl, 'w_104,h_130,c_fill') : it.imageUrl} alt="" width={52} height={65} /> : <span className={co.itemThumb} />}
                  <span>
                    <span className={co.itemName}>{it.productName}</span>
                    <br />
                    <span className={co.itemMeta}>
                      Size {it.size} · {it.colorName} · Qty {it.quantity} · {formatINR(it.unitPrice)} each
                    </span>
                    {order.deliveredAt && order.kind === 'ORDER' && it.variant.product.status === 'PUBLISHED' && (
                      <>
                        <br />
                        <Link href={`/product/${it.variant.product.slug}#reviews`} style={{ fontSize: 13, textDecoration: 'underline' }}>
                          Write a review
                        </Link>
                      </>
                    )}
                  </span>
                  <span>{formatINR(it.lineTotal)}</span>
                </li>
              ))}
            </ul>
          </section>

          {returns && <OrderReturns options={returns} href={`/order/${order.orderNumber}/return`} />}
          <section className={styles.section} aria-labelledby="timeline">
            <div className={styles.sectionHead}>
              <h2 id="timeline">Status</h2>
            </div>
            <ol className={styles.timeline}>
              {order.statusHistory.map((h) => (
                <li key={h.id}>
                  {STATUS_LABELS[h.toStatus]}
                  <small>{when.format(h.createdAt)}</small>
                </li>
              ))}
            </ol>
            {order.trackingNumber && (
              <p style={{ margin: '16px 0 0', fontSize: 14 }}>
                Tracking: {order.courierName ?? 'Courier'} · <b>{order.trackingNumber}</b>
                {track && (
                  <>
                    {' '}
                    ·{' '}
                    <a href={track.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>
                      Track on {track.name}
                    </a>
                  </>
                )}
              </p>
            )}
          </section>

          <section className={styles.section} aria-labelledby="ship">
            <div className={styles.sectionHead}>
              <h2 id="ship">Delivery address</h2>
            </div>
            <address style={{ fontStyle: 'normal', fontSize: 14, lineHeight: 1.6 }}>
              <b>{address.fullName}</b> · {address.phone}
              <br />
              {[address.line1, address.line2, address.landmark].filter(Boolean).join(', ')}
              <br />
              {address.city}, {address.state} {address.pincode}
            </address>
          </section>
        </div>

        <aside className={co.aside} aria-labelledby="summary">
          <h2 id="summary" className={co.asideTitle}>
            Summary
          </h2>
          <div className={co.rows} style={{ borderTop: 0, paddingTop: 0 }}>
            <div className={co.row}>
              <span>Subtotal</span>
              <span>{formatINR(order.subtotal)}</span>
            </div>
            {order.discountTotal > 0 && (
              <div className={co.row}>
                <span>{order.couponCode ? `Coupon ${order.couponCode}` : 'Discount'}</span>
                <span>− {formatINR(order.discountTotal)}</span>
              </div>
            )}
            <div className={co.row}>
              <span>Shipping</span>
              <span>{order.shippingTotal === 0 ? 'Free' : formatINR(order.shippingTotal)}</span>
            </div>
            <div className={co.row}>
              <span>GST {order.pricesIncludeGst ? '(included)' : ''}</span>
              <span>{formatINR(order.taxTotal)}</span>
            </div>
            {intra ? (
              <>
                <div className={`${co.row} ${co.sub}`}>
                  <span>CGST</span>
                  <span>{formatINR(order.cgstTotal)}</span>
                </div>
                <div className={`${co.row} ${co.sub}`}>
                  <span>SGST</span>
                  <span>{formatINR(order.sgstTotal)}</span>
                </div>
              </>
            ) : (
              order.taxTotal > 0 && (
                <div className={`${co.row} ${co.sub}`}>
                  <span>IGST</span>
                  <span>{formatINR(order.igstTotal)}</span>
                </div>
              )
            )}
            <div className={co.total}>
              <span>Total</span>
              <span>{formatINR(order.grandTotal)}</span>
            </div>
          </div>
          <div className={co.rows}>
            <div className={co.row}>
              <span>Payment</span>
              <span>
                {paid
                  ? `${METHOD[paid.method ?? ''] ?? 'Online'}${paid.capturedAt ? `, ${when.format(paid.capturedAt)}` : ''}`
                  : order.paidAt
                    ? `Paid ${when.format(order.paidAt)}`
                    : 'Not paid'}
              </span>
            </div>
            {order.invoice && (
              <div className={co.row}>
                <span>Invoice</span>
                <span>{order.invoice.invoiceNumber}</span>
              </div>
            )}
          </div>
          <div className={styles.actions}>
            {order.invoice && (
              // A plain link: the PDF route checks that this order is yours.
              <a href={`/api/orders/${order.orderNumber}/invoice`} className={`btn ${styles.small}`} download>
                Download invoice (PDF)
              </a>
            )}
            {canCancel && <CancelOrder orderNumber={order.orderNumber} paid={order.status === 'PAID'} />}
          </div>
          {!canCancel && ['PROCESSING', 'SHIPPED'].includes(order.status) && <p className={styles.hint}>Already being packed or shipped. Need help? Contact us.</p>}
        </aside>
      </div>
    </>
  );
}
