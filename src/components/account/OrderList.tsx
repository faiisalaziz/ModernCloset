/* eslint-disable @next/next/no-img-element -- small thumbnails already resized by Cloudinary */
import Link from 'next/link';
import { imageUrl } from '@/lib/catalog/image-rules';
import { isCloudinaryUrl } from '@/lib/catalog/cloudinary-loader';
import { formatINR } from '@/lib/money';
import { STATUS_LABELS, type OrderStatus } from '@/lib/orders/status';
import styles from './account.module.css';

export type OrderRow = {
  orderNumber: string;
  status: OrderStatus;
  placedAt: Date;
  grandTotal: number;
  expiresAt: Date | null;
  items: { productName: string; imageUrl: string | null; quantity: number }[];
};

const date = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' });

export function statusClass(status: OrderStatus) {
  if (['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(status)) return styles.good;
  if (['CANCELLED', 'FAILED', 'REFUNDED'].includes(status)) return styles.bad;
  return '';
}

export function statusLabel(o: { status: OrderStatus; expiresAt: Date | null }) {
  return o.status === 'PENDING' && o.expiresAt && o.expiresAt <= new Date() ? 'Payment window expired' : STATUS_LABELS[o.status];
}

export function OrderList({ orders }: { orders: OrderRow[] }) {
  return (
    <ul className={styles.orders}>
      {orders.map((o) => {
        const first = o.items[0];
        const units = o.items.reduce((n, i) => n + i.quantity, 0);
        const img = first?.imageUrl ? (isCloudinaryUrl(first.imageUrl) ? imageUrl(first.imageUrl, 'w_112,h_140,c_fill') : first.imageUrl) : null;
        return (
          <li key={o.orderNumber}>
            <Link href={`/account/orders/${o.orderNumber}`} className={styles.orderRow}>
              {img ? <img className={styles.thumb} src={img} alt="" width={56} height={70} /> : <span className={styles.thumb} />}
              <span className={styles.orderMain}>
                <b>{o.orderNumber}</b>
                <span className={styles.meta}>
                  {date.format(o.placedAt)} · {first?.productName ?? 'Order'}
                  {o.items.length > 1 ? ` and ${o.items.length - 1} more` : ''} · {units} {units === 1 ? 'item' : 'items'}
                </span>
                <span className={`${styles.status} ${statusClass(o.status)}`}>{statusLabel(o)}</span>
              </span>
              <span style={{ fontWeight: 700 }}>{formatINR(o.grandTotal)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
