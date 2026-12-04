'use client';

import { useActionState } from 'react';
import { trackOrderAction } from '@/app/(shop)/track/actions';
import type { TrackResult } from '@/server/account/track';
import styles from './account.module.css';

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

export function TrackForm() {
  const [state, action, pending] = useActionState<TrackResult | null, FormData>(trackOrderAction, null);
  const fieldErr = state && !state.ok ? state.field : undefined;
  const typed = state && !state.ok ? state.values : undefined;
  return (
    <>
      <form key={JSON.stringify(typed ?? null)} action={action} className={`${styles.section} ${styles.form}`} aria-label="Track an order">
        <div className={styles.grid2}>
          <div className={styles.field}>
            <label htmlFor="t-order">Order number</label>
            <input id="t-order" name="orderNumber" className={styles.input} placeholder="WEB-2026-000123" defaultValue={typed?.orderNumber} required maxLength={20} autoComplete="off" aria-invalid={fieldErr === 'orderNumber'} aria-describedby={fieldErr === 'orderNumber' ? 't-error' : undefined} />
          </div>
          <div className={styles.field}>
            <label htmlFor="t-contact">Email or phone used for the order</label>
            <input id="t-contact" name="contact" className={styles.input} defaultValue={typed?.contact} required maxLength={254} autoComplete="email" aria-invalid={fieldErr === 'contact'} aria-describedby={fieldErr === 'contact' ? 't-error' : undefined} />
          </div>
        </div>
        <div className={styles.actions}>
          <button type="submit" className="btn btn--solid" disabled={pending}>
            {pending ? 'Looking…' : 'Track order'}
          </button>
        </div>
        {state && !state.ok && (
          <p id="t-error" className={styles.err} role="alert">
            {state.message}
          </p>
        )}
      </form>

      {state?.ok && (
        <section className={styles.section} aria-labelledby="t-result" aria-live="polite">
          <div className={styles.sectionHead}>
            <h2 id="t-result">{state.orderNumber}</h2>
            <span className={styles.status}>{state.status}</span>
          </div>
          <ol className={styles.timeline}>
            {state.timeline.map((t, i) => (
              <li key={i}>
                {t.status}
                <small>{when.format(new Date(t.at))}</small>
              </li>
            ))}
          </ol>
          {state.tracking && (
            <p style={{ margin: '16px 0 0', fontSize: 14 }}>
              {state.tracking.courier} · <b>{state.tracking.number}</b>
              {state.tracking.url && (
                <>
                  {' '}
                  ·{' '}
                  <a href={state.tracking.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>
                    Track the parcel
                  </a>
                </>
              )}
            </p>
          )}
        </section>
      )}
    </>
  );
}
