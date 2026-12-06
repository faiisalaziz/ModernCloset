'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModalPanel } from '@/lib/a11y/use-modal-panel';
import styles from './shop.module.css';

type Section = 'size' | 'colour' | 'price';
const SECTION_ID: Record<Section, string> = { size: 'f-size', colour: 'f-colour', price: 'f-price' };
const SECTION_LABEL: Record<Section, string> = { size: 'Size', colour: 'Colour', price: 'Price' };

/**
 * The listing's filter buttons ("Filter", then quick Size / Colour / Price) and the panel they open: a side drawer
 * on desktop, a bottom sheet on phones. A quick button opens the same panel scrolled to its section. The panel is
 * a modal dialog (focus trapped, Escape closes, focus returns) and inert while closed.
 */
export function FilterDrawer({
  count,
  quick,
  active,
  children,
}: {
  count: number;
  /** Which quick buttons to show (sections that have options on this page). */
  quick: { size: boolean; colour: boolean };
  /** Which sections currently filter the results (bold button). */
  active: Record<Section, boolean>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const pathname = usePathname();
  const params = useSearchParams();

  // Close after Apply (the URL changes).
  const urlKey = `${pathname}?${params.toString()}`;
  const [lastUrl, setLastUrl] = useState(urlKey);
  if (urlKey !== lastUrl) {
    setLastUrl(urlKey);
    setOpen(false);
  }

  // The panel is rendered at the end of <body>: inside the sticky bar it would sit under the sticky header.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const close = useCallback(() => setOpen(false), []);
  useModalPanel({ open, onClose: close, panel, opener });

  const openAt = (button: HTMLButtonElement, section?: Section) => {
    opener.current = button;
    setOpen(true);
    if (!section) return;
    // After the panel has opened (and focused its first control), jump to the section.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = document.getElementById(SECTION_ID[section]);
        el?.scrollIntoView({ block: 'start' });
        el?.querySelector<HTMLElement>('input, select, button')?.focus({ preventScroll: true });
      }),
    );
  };

  const label = `Filter${count > 0 ? ` (${count})` : ''}`;
  const sections: Section[] = [...(quick.size ? (['size'] as const) : []), ...(quick.colour ? (['colour'] as const) : []), 'price'];
  return (
    <>
      <div className={styles.barButtons}>
        <button type="button" className={styles.barButton} data-active={count > 0} onClick={(e) => openAt(e.currentTarget)} aria-expanded={open} aria-controls="shop-filters">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M4 6h16M7 12h10M10 18h4" />
          </svg>
          {label}
        </button>
        {sections.map((s) => (
          <button key={s} type="button" className={styles.barButton} data-active={active[s]} onClick={(e) => openAt(e.currentTarget, s)} aria-controls="shop-filters" aria-haspopup="dialog">
            {SECTION_LABEL[s]}
          </button>
        ))}
      </div>
      {mounted &&
        createPortal(
          <>
            <button type="button" className={styles.backdrop} data-open={open} aria-label="Close filters" tabIndex={-1} onClick={close} />
            <aside ref={panel} id="shop-filters" className={styles.aside} data-open={open} aria-label="Filters" inert={!open} role="dialog" aria-modal="true">
              <div className={styles.drawerHead}>
                <span>{label}</span>
                <button type="button" className={styles.closeButton} onClick={close} aria-label="Close filters">
                  ×
                </button>
              </div>
              {children}
            </aside>
          </>,
          document.body,
        )}
    </>
  );
}
