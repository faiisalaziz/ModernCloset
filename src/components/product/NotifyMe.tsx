'use client';

import { useActionState, useState } from 'react';
import { notifyMeAction } from '@/app/(shop)/product/actions';
import type { BackInStockResult } from '@/server/shop/back-in-stock';
import styles from './product.module.css';

/** "Notify me when back in stock" for the sold-out sizes of the chosen colour. */
export function NotifyMe({ soldOut, colorName, defaultEmail, drop = false }: { soldOut: { id: string; size: string }[]; colorName: string | null; defaultEmail?: string; drop?: boolean }) {
  const [state, action, pending] = useActionState<BackInStockResult | null, FormData>(notifyMeAction, null);
  const [open, setOpen] = useState(false);
  if (soldOut.length === 0) return null;

  if (!open && !state?.ok) {
    return (
      <p className={styles.sizeNote}>
        {drop ? '' : 'Size sold out? '}
        <button type="button" className={styles.linkButton} onClick={() => setOpen(true)}>
          {drop ? 'Email me when it drops' : 'Get an email when it’s back'}
        </button>
      </p>
    );
  }

  return (
    <form action={action} className={styles.box} aria-labelledby="notify-title">
      <p id="notify-title" className={styles.boxTitle}>
        {drop ? 'Notify me when it drops' : 'Notify me when it’s back'}{colorName ? ` in ${colorName}` : ''}
      </p>
      {state?.ok ? (
        <p className={styles.ok} role="status">
          {state.message}
        </p>
      ) : (
        <>
          <div className={styles.inline}>
            {soldOut.length > 1 ? (
              <select name="variantId" className={styles.input} aria-label="Size" style={{ flex: '0 0 110px' }} required defaultValue="">
                <option value="" disabled>
                  Size
                </option>
                {soldOut.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.size}
                  </option>
                ))}
              </select>
            ) : (
              <input type="hidden" name="variantId" value={soldOut[0]!.id} />
            )}
            <input className={styles.input} type="email" name="email" required autoComplete="email" placeholder="Your email" aria-label="Your email" defaultValue={defaultEmail} />
          </div>
          {soldOut.length === 1 && <p className={styles.hint}>Size {soldOut[0]!.size}</p>}
          <button type="submit" className="btn btn--solid" disabled={pending} style={{ justifySelf: 'start' }}>
            {pending ? 'Saving…' : 'Notify me'}
          </button>
          {state && !state.ok && (
            <p className={styles.bad} role="alert">
              {state.error}
            </p>
          )}
        </>
      )}
    </form>
  );
}
