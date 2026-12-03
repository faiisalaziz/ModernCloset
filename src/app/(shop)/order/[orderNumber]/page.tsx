/* eslint-disable @next/next/no-img-element -- small thumbnails already resized by Cloudinary */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { PayButton } from '@/components/checkout/PayButton';
import styles from '@/components/checkout/checkout.module.css';
import { OrderReturns } from '@/components/returns/OrderReturns';
import { returnOptions } from '@/server/returns/returns';
import { imageUrl } from '@/lib/catalog/image-rules';
import { isCloudinaryUrl } from '@/lib/catalog/cloudinary-loader';
import { formatINR } from '@/lib/money';
import { STATUS_LABELS } from '@/lib/orders/status';
import { getCurrentUser } from '@/server/auth/session';
import { findOrderForViewer } from '@/server/orders/access';

// The secret guest link must never leak to other sites through the Referer header.
export const metadata: Metadata = { title: 'Your order', robots: { index: false, follow: false }, referrer: 'no-referrer' };

type Props = { params: Promise<{ orderNumber: string }>; searchParams: Promise<{ t?: string | string[] }> };

const when = (d: Date) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(d);

type Snapshot = { fullName: string; phone: string; line1: string; line2?: string | null; landmark?: string | null; city: string; state: string; pincode: string };

export default async function OrderPage({ params, searchParams }: Props) {
  const [{ orderNumber }, sp, user] = await Promise.all([params, searchParams, getCurrentUser()]);
  const token = typeof sp.t === 'string' ? sp.t : null;
  const order = await findOrderForViewer(orderNumber, { userId: user?.id ?? null, token });
  if (!order) notFound();
  // Logged-in owners get the full account view (timeline, cancel, tracking).
  if (user && order.userId === user.id) redirect(`/account/orders/${order.orderNumber}`);

  const address = order.shippingAddress as Snapshot;
  const expired = order.status === 'PENDING' && !!order.expiresAt && order.expiresAt <= new Date();
  const statusClass = ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(order.status) ? styles.statusPaid : ['CANCELLED', 'FAILED'].includes(order.status) ? styles.statusBad : '';
  const intra = order.igstTotal === 0 && order.taxTotal > 0;
  const lastFailure = order.payments.find((p) => p.status === 'FAILED' && p.errorDescription)?.errorDescription ?? null;
  const returns = await returnOptions(order.orderNumber, { userId: user?.id ?? null, token });
  const captured = order.payments.some((p) => p.status === 'CAPTURED' || p.status === 'REFUNDED');
  const refund = order.refunds[0] ?? null;
  const paidStatuses = ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'RETURN_REQUESTED', 'RETURNED'];

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>
        {order.status === 'PENDING' ? (
          <>
            Almost <em>there</em>
          </>
        ) : (
          <>
            Order <em>{order.orderNumber.split('-').pop()}</em>
          </>
        )}
      </h1>
      <p className={styles.lede}>
        Order <b>{order.orderNumber}</b> · placed {when(order.placedAt)} · <span className={`${styles.status} ${statusClass}`}>{expired ? 'Payment window expired' : STATUS_LABELS[order.status]}</span>
      </p>

      <div className={styles.layout}>
        <div className={styles.steps}>
          {order.status === 'PENDING' && !expired && (
            <section className={styles.next} aria-labelledby="next">
              <h2 id="next">Pay to confirm your order</h2>
              <p>Your items are reserved until {when(order.expiresAt!)}.</p>
              <PayButton orderNumber={order.orderNumber} token={token} amount={order.grandTotal} expiresAtLabel={when(order.expiresAt!)} lastFailure={lastFailure} />
            </section>
          )}
          {order.status === 'CANCELLED' && captured && (
            <div className={styles.warn} role="status">
              <b>Your payment arrived after we had to release your items, and they’ve sold out.</b>
              <span>
                {refund?.status === 'PROCESSED'
                  ? `We’ve refunded ${formatINR(refund.amount)}.`
                  : `We’re refunding ${formatINR(order.grandTotal)} to your original payment method; banks usually take 5–7 working days.`}
              </span>
            </div>
          )}
          {order.status === 'REFUNDED' && (
            <div className={styles.warn} role="status">
              <b>This order was refunded.</b>
              {refund && <span>{formatINR(refund.amount)} went back to your original payment method.</span>}
            </div>
          )}
          {(expired || order.status === 'CANCELLED') && !captured && (
            <div className={styles.warn} role="status">
              <b>This order wasn’t paid in time, so the items were released.</b>
              <span>Your bag still has them. You can check out again.</span>
              <Link href="/cart" className={`btn ${styles.small}`} style={{ justifySelf: 'start' }}>
                Go to my bag
              </Link>
            </div>
          )}
          {paidStatuses.includes(order.status) && (
            <div className={styles.warn} role="status" style={{ background: '#e6f4ea', borderColor: '#9fd3ae' }}>
              <b>Payment received. Thank you!</b>
              <span>
                {order.invoice ? `Invoice ${order.invoice.invoiceNumber}. ` : ''}We’ll email {order.email} when it ships.
              </span>
              {order.invoice && (
                <a href={`/api/orders/${order.orderNumber}/invoice${token ? `?t=${encodeURIComponent(token)}` : ''}`} download style={{ textDecoration: 'underline', fontSize: 14 }}>
                  Download invoice (PDF)
                </a>
              )}
            </div>
          )}

          <section className={styles.step} aria-labelledby="o-address">
            <h2 id="o-address" className={styles.stepHead}>
              Delivery
            </h2>
            <address className={styles.address}>
              <b>{address.fullName}</b> · {address.phone}
              <br />
              {[address.line1, address.line2, address.landmark].filter(Boolean).join(', ')}
              <br />
              {address.city}, {address.state} {address.pincode}
            </address>
            <p className={styles.hint} style={{ marginTop: 10 }}>
              Updates go to {order.email} and {order.phone}.
            </p>
          </section>

          {returns && <OrderReturns options={returns} href={`/order/${order.orderNumber}/return${token ? `?t=${encodeURIComponent(token)}` : ''}`} />}
          <section className={styles.step} aria-labelledby="o-history">
            <h2 id="o-history" className={styles.stepHead}>
              History
            </h2>
            <ol className={styles.history}>
              {order.statusHistory.map((h) => (
                <li key={h.id}>
                  {when(h.createdAt)}: {STATUS_LABELS[h.toStatus]}
                  {h.note ? ` (${h.note})` : ''}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className={styles.aside} aria-labelledby="o-summary">
          <h2 id="o-summary" className={styles.asideTitle}>
            Summary
          </h2>
          <ul className={styles.items}>
            {order.items.map((it) => (
              <li key={it.id} className={styles.item}>
                {it.imageUrl ? <img src={isCloudinaryUrl(it.imageUrl) ? imageUrl(it.imageUrl, 'w_104,h_130,c_fill') : it.imageUrl} alt="" width={52} height={65} /> : <span className={styles.itemThumb} />}
                <span>
                  <span className={styles.itemName}>{it.productName}</span>
                  <br />
                  <span className={styles.itemMeta}>
                    {it.size} · {it.colorName} · Qty {it.quantity} · {formatINR(it.unitPrice)} each
                  </span>
                </span>
                <span>{formatINR(it.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <div className={styles.rows}>
            <div className={styles.row}>
              <span>Subtotal</span>
              <span>{formatINR(order.subtotal)}</span>
            </div>
            {order.discountTotal > 0 && (
              <div className={styles.row}>
                <span>{order.couponCode ? `Coupon ${order.couponCode}` : 'Discount'}</span>
                <span>− {formatINR(order.discountTotal)}</span>
              </div>
            )}
            <div className={styles.row}>
              <span>Shipping</span>
              <span>{order.shippingTotal === 0 ? 'Free' : formatINR(order.shippingTotal)}</span>
            </div>
            <div className={styles.row}>
              <span>GST {order.pricesIncludeGst ? '(included)' : ''}</span>
              <span>{formatINR(order.taxTotal)}</span>
            </div>
            {intra ? (
              <>
                <div className={`${styles.row} ${styles.sub}`}>
                  <span>CGST</span>
                  <span>{formatINR(order.cgstTotal)}</span>
                </div>
                <div className={`${styles.row} ${styles.sub}`}>
                  <span>SGST</span>
                  <span>{formatINR(order.sgstTotal)}</span>
                </div>
              </>
            ) : (
              order.taxTotal > 0 && (
                <div className={`${styles.row} ${styles.sub}`}>
                  <span>IGST</span>
                  <span>{formatINR(order.igstTotal)}</span>
                </div>
              )
            )}
            <div className={styles.total}>
              <span>Total</span>
              <span>{formatINR(order.grandTotal)}</span>
            </div>
          </div>
          {!user && token && <p className={styles.hint}>Bookmark this page: it’s your private link to this order.</p>}
        </aside>
      </div>
    </div>
  );
}
