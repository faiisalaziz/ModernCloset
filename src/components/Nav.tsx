import Link from 'next/link';
import { getStoreMenu, MENU_MAX, type MenuCategory } from '@/server/shop/menu';
import { CartButton } from './cart/CartButton';
import { HeaderShell } from './header/HeaderShell';
import { MegaMenu } from './header/MegaMenu';
import { MobileMenu } from './header/MobileMenu';
import { SearchBox } from './shop/SearchBox';
import styles from './header/header.module.css';

// Site header for every storefront page. A server component: the categories come from the database (only those
// with visible products), and only the menus, search, bag and the hide-on-scroll shell are client code.

export async function Nav() {
  const menu: MenuCategory[] = await getStoreMenu().catch(() => []);
  return (
    <HeaderShell className={styles.header}>
      <div className={styles.bar}>
        <div className={styles.start}>
          <MobileMenu categories={menu} />
          <Link className={styles.logo} href="/">
            MC.<span className="visually-hidden"> Modern Closet home</span>
          </Link>
        </div>
        <MegaMenu categories={menu.slice(0, MENU_MAX)} />
        <div className={styles.actions}>
          <SearchBox />
          <Link href="/account" className={styles.icon} aria-label="Your account" title="Your account">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" />
            </svg>
          </Link>
          <Link href="/account/wishlist" className={`${styles.icon} ${styles.wishlist}`} aria-label="Wishlist" title="Wishlist">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M12 20s-7-4.4-9.2-8.8C1.3 8.2 3 4.5 6.6 4.5c2.1 0 3.6 1.2 4.4 2.6.8-1.4 2.3-2.6 4.4-2.6 3.6 0 5.3 3.7 3.8 6.7C19 15.6 12 20 12 20Z" />
            </svg>
          </Link>
          <CartButton />
        </div>
      </div>
    </HeaderShell>
  );
}
