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
  /** Renders the button that opens the dialog (uncontrolled use). */
  trigger?: (open: () => void) => ReactNode;
  /** Controlled use: open the dialog from code (e.g. after a check), and hear when it closes. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/**
 * Asks "are you sure?" before an action. Built on the browser's <dialog>, so focus is
 * trapped, Esc cancels and screen readers announce it as a modal.
 *   <ConfirmDialog title="Archive product?" description="..." tone="danger"
 *     onConfirm={() => archive(id)} trigger={(open) => <button onClick={open}>Archive</button>} />
 * or controlled:  <ConfirmDialog open={show} onOpenChange={setShow} ... />
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'default',
  onConfirm,
  trigger,
  open: controlledOpen,
  onOpenChange,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [internalOpen, setInternalOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isOpen = controlledOpen ?? internalOpen;

  // Keep the native <dialog> in step with isOpen.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  const setOpen = (next: boolean) => {
    if (!next) setError(null);
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };

  async function confirm() {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {trigger?.(() => setOpen(true))}
      <dialog
        ref={ref}
        className={styles.dialog}
        aria-labelledby={titleId}
        onCancel={(e) => pending && e.preventDefault()}
        onClose={() => isOpen && setOpen(false)}
      >
        <div className={styles.dialogBody}>
          <h2 id={titleId}>{title}</h2>
          <div className={styles.dialogText}>{description}</div>
          {error && (
            <p className={styles.error} role="alert" style={{ marginTop: 12 }}>
              {error}
            </p>
          )}
        </div>
        <div className={styles.dialogActions}>
          <button type="button" className={`${styles.button} ${styles.secondary}`} onClick={() => setOpen(false)} disabled={pending} autoFocus>
            {cancelLabel}
          </button>
          <button type="button" className={`${styles.button} ${tone === 'danger' ? styles.danger : styles.primary}`} onClick={confirm} disabled={pending}>
            {pending ? 'Working…' : confirmLabel}
          </button>
        </div>
      </dialog>
    </>
  );
}
