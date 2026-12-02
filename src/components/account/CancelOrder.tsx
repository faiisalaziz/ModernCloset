'use client';

import { useActionState, useRef } from 'react';
import { cancelOrderAction, type FormResult } from '@/app/(shop)/account/actions';
import styles from './account.module.css';

/** "Cancel order" with a confirm dialog. The server re-checks whether it's still allowed. */
export function CancelOrder({ orderNumber, paid }: { orderNumber: string; paid: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState<FormResult, FormData>(cancelOrderAction, {});

  return (
    <>
      <button type="button" className={`btn ${styles.small}`} onClick={() => dialog.current?.showModal()}>
        Cancel order
      </button>
      {state.message && (
        <p className={state.ok ? styles.ok : styles.err} role="status">
          {state.message}
        </p>
      )}
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="cancel-title">
        <form
          action={action}
          className={styles.dialogBody}
          onSubmit={() => {
            setTimeout(() => dialog.current?.close(), 0);
          }}
        >
          <h2 id="cancel-title">Cancel this order?</h2>
          <p className={styles.hint}>
            {paid
              ? 'We’ll stop it from being packed and ask for a full refund to your original payment method. Refunds are checked by our team and usually reach you in 5–7 working days.'
              : 'Your items will be released and you won’t be charged.'}
          </p>
          <input type="hidden" name="orderNumber" value={orderNumber} />
          <div className={styles.field}>
            <label htmlFor="cancel-reason">Reason (optional)</label>
            <input id="cancel-reason" name="reason" className={styles.input} maxLength={300} placeholder="e.g. ordered the wrong size" />
          </div>
          <div className={styles.actions}>
            <button type="submit" className="btn btn--solid" disabled={pending}>
              {pending ? 'Cancelling…' : 'Yes, cancel order'}
            </button>
            <button type="button" className={`btn ${styles.small}`} onClick={() => dialog.current?.close()}>
              Keep order
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
