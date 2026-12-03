import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePermission } from '@/server/auth/session';
import { addressOf, getAdminOrder } from '@/server/orders/admin';
import { getSettings } from '@/server/settings';
import adminStyles from '../../../admin.module.css';
import styles from '../../orders.module.css';
import { PrintButton } from './PrintButton';

export const metadata: Metadata = { title: 'Packing slip', robots: { index: false } };

const day = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' });

// What goes in the parcel: items with SKU, size and colour, and the delivery address. No prices
// (gifts are common); the GST invoice is a separate PDF.
export default async function PackingSlipPage({ params }: { params: Promise<{ orderNumber: string }> }) {
  await requirePermission('orders.manage', { redirect: true });
  const { orderNumber } = await params;
  const [order, settings] = await Promise.all([getAdminOrder(orderNumber), getSettings()]);
  if (!order) notFound();
  const a = addressOf(order.shippingAddress);
  const units = order.items.reduce((s, i) => s + i.quantity, 0);

  return (
    <>
      <div className={styles.printBar}>
        <Link href={`/admin/orders/${order.orderNumber}`} className="btn">
          ← Back to order
        </Link>
        <PrintButton />
      </div>
      <article className={styles.slip} aria-label={`Packing slip for ${order.orderNumber}`}>
        <header className={styles.slipHead}>
          <div>
            <h1>Packing slip</h1>
            <p style={{ margin: '6px 0 0' }}>
              Order <b>{order.orderNumber}</b> · {day.format(order.placedAt)}
            </p>
            {order.invoice && <p style={{ margin: '2px 0 0', fontSize: 13 }}>Invoice {order.invoice.invoiceNumber}</p>}
          </div>
          <div style={{ textAlign: 'right', fontSize: 13 }}>
            <b>{settings['business.name']}</b>
            {settings['business.address'] && <div style={{ whiteSpace: 'pre-line' }}>{settings['business.address']}</div>}
          </div>
        </header>

        <div className={styles.slipAddr}>
          <div>
            <b>Ship to</b>
            <p>
              {a.fullName}
              <br />
              {[a.line1, a.line2].filter(Boolean).join(', ')}
              {a.landmark && (
                <>
                  <br />
                  Near {a.landmark}
                </>
              )}
              <br />
              {a.city}, {a.state} – {a.pincode}
              <br />
              Phone: {a.phone ?? order.phone}
            </p>
          </div>
          <div>
            <b>Shipment</b>
            <p>
              {order.courierName ? `${order.courierName} · ${order.trackingNumber}` : 'Courier: ____________________'}
              <br />
              {order.courierName ? '' : 'AWB: ____________________'}
              <br />
              {units} piece{units === 1 ? '' : 's'} in {order.items.length} line{order.items.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        <table className={styles.items}>
          <thead>
            <tr>
              <th aria-label="Packed" />
              <th>Item</th>
              <th>SKU</th>
              <th>Colour</th>
              <th>Size</th>
              <th className={styles.num}>Qty</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((i) => (
              <tr key={i.id}>
                <td>
                  <span className={styles.check} />
                </td>
                <td>{i.productName}</td>
                <td className={adminStyles.mono}>{i.sku}</td>
                <td>{i.colorName}</td>
                <td>{i.size}</td>
                <td className={styles.num}>
                  <b>{i.quantity}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p style={{ marginTop: 24, fontSize: 13 }}>Packed by: ____________________ &nbsp; Checked by: ____________________</p>
        <p style={{ marginTop: 8, fontSize: 12, color: '#555' }}>Thank you for shopping with {settings['business.name']}. Questions? Reply to your order email.</p>
      </article>
    </>
  );
}
