'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import styles from './shop.module.css';

/**
 * On phones and tablets the filters open in a drawer from the right ("Filters (3)" button);
 * on desktop the same panel is a sticky sidebar.
 */
export function FilterDrawer({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const params = useSearchParams();

  // Close after Apply (the URL changes).
  const urlKey = `${pathname}?${params.toString()}`;
  const [lastUrl, setLastUrl] = useState(urlKey);
  if (urlKey !== lastUrl) {
    setLastUrl(urlKey);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.querySelector<HTMLElement>('button')?.focus();
    const button = opener.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      button?.focus();
    };
  }, [open]);

  const label = `Filters${count > 0 ? ` (${count})` : ''}`;
  return (
    <>
      <button
        ref={opener}
        type="button"
        className={`btn btn--solid ${styles.filtersButton}`}
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="shop-filters"
      >
        {label}
      </button>
      <button type="button" className={styles.backdrop} data-open={open} aria-label="Close filters" tabIndex={-1} onClick={() => setOpen(false)} />
      <aside ref={panel} id="shop-filters" className={styles.aside} data-open={open} aria-label="Filters">
        <div className={styles.drawerHead}>
          <span>{label}</span>
          <button type="button" className={styles.closeButton} onClick={() => setOpen(false)} aria-label="Close filters">
            ×
          </button>
        </div>
        {children}
      </aside>
    </>
  );
}
