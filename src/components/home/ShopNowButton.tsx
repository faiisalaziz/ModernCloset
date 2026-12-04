import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from './shop-now-button.module.css';

/**
 * Small, understated "SHOP NOW": uppercase, letter-spaced text with a thin underline that thickens on hover.
 * Takes the colour of where it sits (white on the hero). 44 px tall tap area; visible keyboard focus.
 */
export function ShopNowButton({ href = '/shop', children = 'Shop now', className }: { href?: string; children?: ReactNode; className?: string }) {
  return (
    <Link href={href} className={`${styles.button} ${className ?? ''}`}>
      <span className={styles.label}>{children}</span>
    </Link>
  );
}
