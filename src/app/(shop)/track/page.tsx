import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/account/account.module.css';
import { TrackForm } from '@/components/account/TrackForm';

export const metadata: Metadata = { title: 'Track your order', description: 'Check the status of a Modern Closet order.', robots: { index: false, follow: true } };

export default function TrackPage() {
  return (
    <div className={styles.page} style={{ maxWidth: 760, margin: '0 auto' }}>
      <h1 className={styles.title}>
        Track your <em>order</em>
      </h1>
      <p className={styles.lede}>
        Enter your order number and the email or phone you used at checkout. Have an account? <Link href="/account/orders">See your orders</Link>.
      </p>
      <TrackForm />
    </div>
  );
}
