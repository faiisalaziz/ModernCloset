import type { Metadata } from 'next';
import Link from 'next/link';
import { INDIAN_STATES } from '@/lib/india';
import { requirePermission } from '@/server/auth/session';
import { listAllStores } from '@/server/content/stores';
import { PageHeader } from '../PageHeader';
import styles from '../coupons/coupons.module.css';
import { StoreForm } from './StoreForm';

export const metadata: Metadata = { title: 'Stores' };

export default async function StoresAdminPage() {
  await requirePermission('content.manage', { redirect: true });
  const stores = await listAllStores();
  const states = INDIAN_STATES.map((s) => s.name);
  return (
    <>
      <PageHeader
        title="Stores"
        description="Your physical shops, listed on the public Stores page. Website stock is separate from store stock. Changes appear within a few minutes."
        actions={
          <Link href="/stores" className="btn" target="_blank">
            View Stores page
          </Link>
        }
      />
      <div className={styles.form} style={{ maxWidth: 1000 }}>
        {stores.map((s) => (
          <details key={s.id} className={styles.panel} style={{ padding: 14 }}>
            <summary style={{ cursor: 'pointer' }}>
              <span className={`${styles.pill} ${s.isActive ? styles.pill_active : styles.pill_paused}`}>{s.isActive ? 'shown' : 'hidden'}</span> {s.name} · {s.city}
            </summary>
            <StoreForm
              id={s.id}
              states={states}
              values={{ name: s.name, line1: s.line1, line2: s.line2 ?? '', city: s.city, state: s.state, pincode: s.pincode, phone: s.phone ?? '', hours: s.hours ?? '', mapUrl: s.mapUrl ?? '', isActive: s.isActive, sortOrder: String(s.sortOrder) }}
            />
          </details>
        ))}
        <section className={styles.panel}>
          <h2>{stores.length ? 'Add another store' : 'Add your first store'}</h2>
          <StoreForm states={states} values={{ isActive: true }} />
        </section>
      </div>
    </>
  );
}
