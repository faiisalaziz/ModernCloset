import { STATUS_LABELS, type OrderStatus } from '@/lib/orders/status';
import styles from './orders.module.css';

const TONE: Partial<Record<OrderStatus, string>> = {
  PAID: 'go',
  PROCESSING: 'go',
  SHIPPED: 'info',
  DELIVERED: 'done',
  PENDING: 'wait',
  RETURN_REQUESTED: 'warn',
  RETURNED: 'warn',
  CANCELLED: 'bad',
  FAILED: 'bad',
  REFUNDED: 'bad',
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`${styles.status} ${styles[`tone_${TONE[status] ?? 'wait'}`]}`}>{STATUS_LABELS[status]}</span>;
}
