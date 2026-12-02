import type { Metadata } from 'next';
import Link from 'next/link';
import { can } from '@/lib/permissions';
import { requirePermission } from '@/server/auth/session';
import styles from './admin.module.css';
import { PageHeader } from './PageHeader';

export const metadata: Metadata = { title: 'Dashboard' };

// Placeholder cards; they get real numbers once orders, inventory and returns exist.
const CARDS = [
  { label: "Today's sales", value: '₹—', note: 'Paid orders since midnight (IST)' },
  { label: 'Orders', value: '—', note: 'Waiting to be packed' },
  { label: 'Low stock', value: '—', note: 'Variants at or below their alert level' },
  { label: 'Pending returns', value: '—', note: 'Return requests to review' },
];

export default async function DashboardPage() {
  const user = await requirePermission('dashboard.view', { redirect: true });
  const firstName = (user.name || user.email).split(/[\s@]/)[0];

  return (
    <div className={styles.stack}>
      <PageHeader title={`Hello, ${firstName}`} description="Here's how the store is doing today." />
      <section className={styles.cards} aria-label="Today at a glance">
        {CARDS.map((c) => (
          <article key={c.label} className={styles.card}>
            <span className={styles.cardLabel}>{c.label}</span>
            <span className={styles.cardValue}>{c.value}</span>
            <span className={styles.cardNote}>{c.note} · not connected yet</span>
          </article>
        ))}
      </section>
      {can(user, 'audit.view') && (
        <p className={styles.muted}>
          Recent admin activity is in the <Link href="/admin/audit-log">audit log</Link>. Reusable components are previewed on the{' '}
          <Link href="/admin/ui-kit">UI kit</Link> page.
        </p>
      )}
    </div>
  );
}
