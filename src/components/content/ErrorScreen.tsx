import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from './content.module.css';

/** Branded 404 / error screen: big accent numeral, short message, ways back into the shop. */
export function ErrorScreen({ code, title, children, actions }: { code: string; title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className={styles.error}>
      <div>
        <p className={styles.big} aria-hidden="true">
          {code}
        </p>
        <h1>{title}</h1>
        <p>{children}</p>
        <div className={styles.cta}>
          {actions ?? (
            <>
              <Link className="btn btn--solid" href="/shop">
                Shop the collection
              </Link>
              <Link className="btn" href="/">
                Back to home
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
