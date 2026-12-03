'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { logoutAction } from '@/app/(shop)/account/actions';
import styles from './account.module.css';

const LINKS = [
  { href: '/account', label: 'Overview' },
  { href: '/account/orders', label: 'Orders' },
  { href: '/account/wishlist', label: 'Wishlist' },
  { href: '/account/addresses', label: 'Addresses' },
  { href: '/account/profile', label: 'Profile' },
];

export function AccountNav() {
  const path = usePathname();
  return (
    <nav className={styles.nav} aria-label="Account">
      {LINKS.map((l) => {
        const active = l.href === '/account' ? path === '/account' : path.startsWith(l.href);
        return (
          <Link key={l.href} href={l.href} aria-current={active ? 'page' : undefined}>
            {l.label}
          </Link>
        );
      })}
      <form action={logoutAction}>
        <button type="submit" className={styles.navOut}>
          Log out
        </button>
      </form>
    </nav>
  );
}
