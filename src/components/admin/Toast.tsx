'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import styles from './ui.module.css';

type Tone = 'success' | 'error' | 'info';
type Toast = { id: number; message: string; tone: Tone };
type ToastApi = { show: (message: string, tone?: Tone) => void };

const ToastContext = createContext<ToastApi | null>(null);

/** Wrap the admin area once; then call `useToast().show('Saved')` anywhere inside. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const show = useCallback(
    (message: string, tone: Tone = 'success') => {
      const id = nextId.current++;
      setToasts((t) => [...t.slice(-3), { id, message, tone }]); // keep at most 4
      setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 4000);
    },
    [dismiss],
  );

  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ol className={styles.toasts} aria-live="polite" aria-relevant="additions">
        {toasts.map((t) => (
          <li
            key={t.id}
            className={`${styles.toast} ${t.tone === 'success' ? styles.toastSuccess : t.tone === 'error' ? styles.toastError : ''}`}
            role={t.tone === 'error' ? 'alert' : 'status'}
          >
            <span>{t.message}</span>
            <button type="button" className={styles.toastClose} onClick={() => dismiss(t.id)} aria-label="Dismiss">
              ×
            </button>
          </li>
        ))}
      </ol>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
