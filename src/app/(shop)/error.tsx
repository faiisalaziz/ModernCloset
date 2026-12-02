'use client';

import Link from 'next/link';
import styles from '@/components/shop/shop.module.css';

export default function ShopError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className={styles.page}>
      <div className={styles.empty} role="alert">
        <h2>Something went wrong</h2>
        <p>We couldn’t load these products. Please try again in a moment.</p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" className="btn btn--solid" onClick={() => reset()}>
            Try again
          </button>
          <Link className="btn" href="/">
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
