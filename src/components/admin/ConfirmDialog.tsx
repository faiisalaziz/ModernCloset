'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import styles from './ui.module.css';

type Props = {
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" = red confirm button, for deletes and other destructive actions. */
  tone?: 'default' | 'danger';
  /** Runs on confirm. Throw (or reject) to keep the dialog open and show the error. */
  onConfirm: () => void | Promise<void>;
  /** Renders the button that opens the dialog. */
  trigger: (open: () => void) => ReactNode;
};

/**
 * Asks "are you sure?" before an action. Built on the browser's <dialog>, so focus is
 * trapped, Esc cancels and screen readers announce it as a modal.
 *   <ConfirmDialog title="Archive product?" description="..." tone="danger"
 *     onConfirm={() => archive(id)} trigger={(open) => <button onClick={open}>Archive</button>} />
 */
export function ConfirmDialog({ title, description, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'default', onConfirm, trigger }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep the native <dialog> in step with isOpen.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  const open = () => {
    setError(null);
    setIsOpen(true);
  };
  const close = () => setIsOpen(false);

  async function confirm() {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {trigger(open)}
      <dialog ref={ref} className={styles.dialog} aria-labelledby={titleId} onCancel={(e) => pending && e.preventDefault()}
        onClose={() => setIsOpen(false)}
      >
        <div className={styles.dialogBody}>
          <h2 id={titleId}>{title}</h2>
          <p>{description}</p>
          {error && (
            <p className={styles.error} role="alert" style={{ marginTop: 12 }}>
              {error}
            </p>
          )}
        </div>
        <div className={styles.dialogActions}>
          <button type="button" className={`${styles.button} ${styles.secondary}`} onClick={close} disabled={pending} autoFocus>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`${styles.button} ${tone === 'danger' ? styles.danger : styles.primary}`}
            onClick={confirm}
            disabled={pending}
          >
            {pending ? 'Working…' : confirmLabel}
          </button>
        </div>
      </dialog>
    </>
  );
}
