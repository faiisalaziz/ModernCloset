'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useMediaQuery, useModalPanel } from '@/lib/a11y/use-modal-panel';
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

  const close = useCallback(() => setOpen(false), []);
  useModalPanel({ open, onClose: close, panel, opener });
  // Below 900px the filters are an off-screen drawer: unreachable until opened.
  const isDrawer = useMediaQuery('(max-width: 900px)');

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
      <aside ref={panel} id="shop-filters" className={styles.aside} data-open={open} aria-label="Filters" inert={isDrawer && !open} role={isDrawer ? 'dialog' : undefined} aria-modal={isDrawer ? true : undefined}>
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
