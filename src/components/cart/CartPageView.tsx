'use client';

import { useEffect } from 'react';
import { cartStore, useCart } from '@/lib/cart/store';
import type { CartView } from '@/lib/cart/types';
import { CartBanner, CartError, CartLines, CartSummary, EmptyCart } from './CartParts';
import styles from './cart.module.css';

/** The full /cart page. */
export function CartPageView({ initial = null }: { initial?: CartView | null }) {
  const state = useCart();
  // The server's copy shows until the browser's own fetch (which may merge a guest bag) answers.
  const cart = state.cart ?? initial;
  const { busy, error } = state;
  const loading = state.loading && !cart;

  useEffect(() => {
    void cartStore.refresh();
  }, []);

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>
        Your <em>bag</em>
      </h1>
      {cart && cart.lines.length > 0 && (
        <p className={styles.note} aria-live="polite">
          {cart.itemCount === 1 ? '1 item' : `${cart.itemCount} items`}
        </p>
      )}
      <CartError error={error} />

      {loading && !cart ? (
        <div className={styles.layout}>
          <div>
            <div className={styles.skelLine} />
            <div className={styles.skelLine} />
          </div>
          <div className={styles.skelLine} style={{ height: 320 }} />
        </div>
      ) : !cart || cart.lines.length === 0 ? (
        <EmptyCart />
      ) : (
        <div className={styles.layout}>
          <div>
            <CartBanner cart={cart} busy={busy} />
            <CartLines cart={cart} busy={busy} big />
            <div className={styles.pageTools}>
              <button
                type="button"
                className={styles.remove}
                disabled={busy.size > 0}
                onClick={() => {
                  if (window.confirm('Remove everything from your bag?')) void cartStore.clear();
                }}
              >
                Clear bag
              </button>
            </div>
          </div>
          <aside className={styles.aside} aria-label="Order summary">
            <CartSummary cart={cart} coupon busy={busy} />
          </aside>
        </div>
      )}
    </div>
  );
}
