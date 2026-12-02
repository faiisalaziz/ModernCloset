'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { cartStore, useCart } from '@/lib/cart/store';
import { CartBanner, CartError, CartLines, CartSummary, EmptyCart } from './CartParts';
import styles from './cart.module.css';

/** Header bag icon with a live count; opens the slide-out cart. */
export function CartButton() {
  const { cart, drawerOpen, busy, error, notice, loading } = useCart();
  const pathname = usePathname();
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const count = cart?.itemCount ?? 0;

  // Load (and merge a guest cart after login) whenever a page with the header mounts.
  useEffect(() => {
    void cartStore.refresh();
  }, []);

  // Close when navigating somewhere else.
  useEffect(() => {
    cartStore.close();
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cartStore.close();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.querySelector<HTMLElement>('button')?.focus();
    const back = opener.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
      back?.focus();
    };
  }, [drawerOpen]);

  const onCartPage = pathname === '/cart';

  return (
    <>
      <button
        ref={opener}
        type="button"
        className={styles.cartButton}
        aria-label={`Bag, ${count} ${count === 1 ? 'item' : 'items'}`}
        aria-expanded={drawerOpen}
        aria-controls="cart-drawer"
        onClick={() => (onCartPage ? window.scrollTo({ top: 0 }) : cartStore.open())}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 7h12l-1 13H7L6 7Z" />
          <path d="M9 7a3 3 0 0 1 6 0" />
        </svg>
        {count > 0 && (
          <span className={styles.badge} aria-hidden="true">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      <button type="button" className={styles.backdrop} data-open={drawerOpen} aria-hidden="true" tabIndex={-1} onClick={() => cartStore.close()} />
      <aside ref={panel} id="cart-drawer" className={styles.drawer} data-open={drawerOpen} aria-label="Your bag" aria-hidden={!drawerOpen} role="dialog" aria-modal="true">
        <div className={styles.drawerHead}>
          <h2>Your bag</h2>
          <button type="button" className={styles.close} onClick={() => cartStore.close()} aria-label="Close bag">
            ×
          </button>
        </div>
        <div className={styles.drawerBody}>
          {notice && (
            <p className={styles.notice} role="status">
              {notice}
            </p>
          )}
          <CartError error={error} />
          {cart && <CartBanner cart={cart} busy={busy} />}
          {loading && !cart ? <div className={styles.skelLine} /> : cart && cart.lines.length > 0 ? <CartLines cart={cart} busy={busy} onNavigate={() => cartStore.close()} /> : <EmptyCart onNavigate={() => cartStore.close()} />}
        </div>
        {cart && cart.lines.length > 0 && (
          <div className={styles.drawerFoot}>
            <CartSummary cart={cart} />
            <Link href="/cart" className="btn" style={{ justifyContent: 'center' }} onClick={() => cartStore.close()}>
              View bag
            </Link>
          </div>
        )}
      </aside>
    </>
  );
}
