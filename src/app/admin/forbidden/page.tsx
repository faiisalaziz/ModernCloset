import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/admin/EmptyState';
import { requirePermission } from '@/server/auth/session';
import styles from '../admin.module.css';

export const metadata: Metadata = { title: 'No access' };

// Staff are sent here when they open an admin page their role doesn't allow.
export default async function ForbiddenPage() {
  await requirePermission('admin.access', { redirect: true });
  return (
    <div className={styles.card}>
      <EmptyState
        title="403 · You don't have access"
        description="Your role can't open that page. If you need it, ask an admin to do it for you."
        icon={<span style={{ font: '800 18px var(--serif)' }}>403</span>}
        action={<Link href="/admin">Back to dashboard</Link>}
      />
    </div>
  );
}
