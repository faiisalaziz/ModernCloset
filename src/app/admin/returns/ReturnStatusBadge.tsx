import type { ReturnStatus } from '@/generated/prisma/client';
import styles from '../orders/orders.module.css';

const TONE: Record<ReturnStatus, string> = {
  REQUESTED: 'warn',
  APPROVED: 'info',
  REJECTED: 'bad',
  RECEIVED: 'go',
  REFUNDED: 'done',
  EXCHANGED: 'done',
  CLOSED: 'done',
};

export function ReturnStatusBadge({ status }: { status: ReturnStatus }) {
  return <span className={`${styles.status} ${styles[`tone_${TONE[status]}`]}`}>{status.toLowerCase()}</span>;
}
