import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { ProductImage } from '@/components/shop/ProductImage';
import { getStoreMenu } from '@/server/shop/menu';
import styles from './auth.module.css';

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Shared frame for /login, /signup, /forgot-password, /reset-password, /verify-email:
// a quiet brand panel with one of our product photos on one side, the form on the other.
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const photo = (await getStoreMenu().catch(() => [])).find((c) => c.image)?.image ?? null;
  return (
    <div className={styles.shell}>
      <aside className={styles.brand}>
        <Link href="/" className={styles.logo} aria-label="Modern Closet home">
          MC.
        </Link>
        <div className={styles.brandCopy}>
          <p className={styles.eyebrow}>Men&apos;s clothing · Since 2026</p>
          <p className={styles.brandTitle}>
            Modern
            <br />
            Closet.
          </p>
        </div>
        {photo && (
          <div className={styles.brandPhoto} aria-hidden="true">
            <ProductImage src={photo.url} alt="" sizes="(max-width: 860px) 0px, 30vw" />
          </div>
        )}
      </aside>
      <main className={styles.panel} id="main">
        <div className={styles.card}>{children}</div>
      </main>
    </div>
  );
}
