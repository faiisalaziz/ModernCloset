import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Puffer } from '@/components/Puffer';
import styles from './auth.module.css';

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Shared frame for /login, /signup, /forgot-password, /reset-password, /verify-email:
// the landing page's accent panel and puffer on one side, the form on the other.
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.shell}>
      <aside className={styles.brand}>
        <Link href="/" className={styles.logo} aria-label="Modern Closet home">
          MC.
        </Link>
        <div className={styles.brandCopy}>
          <p className={styles.eyebrow}>
            <span className={styles.dot} />
            Clothing store · Since 2026
          </p>
          <p className={styles.brandTitle}>
            Modern
            <br />
            Closet.
          </p>
        </div>
        <div className={styles.brandJacket} aria-hidden="true">
          <Puffer />
        </div>
      </aside>
      <main className={styles.panel} id="main">
        <div className={styles.card}>{children}</div>
      </main>
    </div>
  );
}
