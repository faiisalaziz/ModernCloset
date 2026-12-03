import Link from 'next/link';
import styles from '@/components/account/account.module.css';
import { formatINR } from '@/lib/money';
import type { ReturnOptions } from '@/server/returns/returns';
import r from './returns.module.css';

const STATUS: Record<string, string> = {
  REQUESTED: 'Requested: we’ll review it soon',
  APPROVED: 'Approved: please send the item back',
  REJECTED: 'Not accepted',
  RECEIVED: 'Received: refund on its way soon',
  REFUNDED: 'Refunded',
  EXCHANGED: 'Received: your new size is being sent',
  CLOSED: 'Completed',
};
const day = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

/** Returns and exchanges on an order page: existing requests, and the button while the window is open. */
export function OrderReturns({ options, href }: { options: NonNullable<ReturnOptions>; href: string }) {
  if (!options.returns.length && !options.open) return null;
  return (
    <section className={styles.section} aria-labelledby="returns">
      <div className={styles.sectionHead}>
        <h2 id="returns">Returns and exchanges</h2>
      </div>
      {options.returns.length > 0 && (
        <ul className={r.list}>
          {options.returns.map((x) => (
            <li key={x.number}>
              <b>{x.number}</b> · {x.type === 'EXCHANGE' ? 'Exchange' : 'Return'} · {STATUS[x.status] ?? x.status}
              <small>
                {x.items.map((i) => `${i.orderItem.productName} (${i.orderItem.size})${i.exchangeVariant ? ` → ${i.exchangeVariant.size}` : ''} × ${i.quantity}`).join(', ')}
              </small>
              {x.status === 'REJECTED' && x.rejectReason && <small>{x.rejectReason}</small>}
              {x.status === 'REFUNDED' && x.refundAmount !== null && <small>{formatINR(x.refundAmount)} refunded</small>}
            </li>
          ))}
        </ul>
      )}
      {options.open && (
        <div className={styles.actions}>
          <Link href={href} className="btn">
            Return or exchange
          </Link>
          {options.deadline && <span className={styles.hint}>Until {day.format(new Date(options.deadline.getTime() - 1000))}</span>}
        </div>
      )}
    </section>
  );
}
