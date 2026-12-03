'use client';

import { useEffect, useState } from 'react';
import { useWishlist, wishlistStore } from '@/lib/wishlist/store';
import s from './wishlist.module.css';

/** Heart toggle for a product (on cards and the product page). */
export function WishlistHeart({ productId, productName, large = false }: { productId: string; productName: string; large?: boolean }) {
  const { ids } = useWishlist();
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    void wishlistStore.load();
  }, []);
  const saved = ids.has(productId);
  return (
    <span className={`${s.wrap} ${large ? s.large : s.card}`}>
      <button
        type="button"
        className={s.heart}
        aria-pressed={saved}
        aria-label={saved ? `Remove ${productName} from your wishlist` : `Save ${productName} to your wishlist`}
        title={saved ? 'Saved to your wishlist' : 'Save to wishlist'}
        onClick={async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const r = await wishlistStore.toggle(productId);
          setMsg(r.ok ? null : (r.error ?? 'Couldn’t update your wishlist.'));
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 6.9 4.5c2 0 3.4 1.1 5.1 3 1.7-1.9 3.1-3 5.1-3 3.5 0 5.5 3.5 4.2 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" />
        </svg>
        {large && <span>{saved ? 'Saved' : 'Save'}</span>}
      </button>
      {msg && (
        <span className={s.msg} role="alert">
          {msg}
        </span>
      )}
    </span>
  );
}
