'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import { useModalPanel } from '@/lib/a11y/use-modal-panel';
import type { MenuCategory } from '@/server/shop/menu';
import styles from './header.module.css';

const HELP_LINKS = [
  { href: '/track', label: 'Track an order' },
  { href: '/shipping-policy', label: 'Shipping' },
  { href: '/returns-policy', label: 'Returns' },
  { href: '/contact', label: 'Contact us' },
];

/**
 * Phones and tablets (below 900px): a menu button opens a full-screen panel. Categories with subcategories
 * drill down to a second panel with a Back button. Focus is trapped while open, Escape closes, focus returns
 * to the menu button, and the closed panel is inert.
 */
export function MobileMenu({ categories }: { categories: MenuCategory[] }) {
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();

  // Close when the page changes (a link was followed).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
    setLevel(null);
  }

  const close = useCallback(() => {
    setOpen(false);
    setLevel(null);
  }, []);
  useModalPanel({ open, onClose: close, panel, opener });

  const sub = categories.find((c) => c.slug === level) ?? null;

  const goTo = (slug: string | null) => {
    setLevel(slug);
    // Move focus to the first control of the panel that just slid in.
    requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>(`[data-level="${slug ?? 'root'}"] button, [data-level="${slug ?? 'root'}"] a`)?.focus());
  };

  return (
    <>
      <button ref={opener} type="button" className={`${styles.icon} ${styles.menuButton}`} aria-label="Menu" aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen(true)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M3 6h18M3 12h18M3 18h18" />
        </svg>
      </button>

      <div ref={panel} id="mobile-menu" className={styles.mm} data-open={open} role="dialog" aria-modal="true" aria-label="Menu" inert={!open}>
        <div className={styles.mmHead}>
          <Link href="/" className={styles.logo} onClick={close}>
            MC.<span className="visually-hidden"> Modern Closet home</span>
          </Link>
          <button type="button" className={styles.icon} aria-label="Close menu" onClick={close}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M5 5l14 14M19 5L5 19" />
            </svg>
          </button>
        </div>

        <div className={styles.mmTrack} data-level={sub ? 'sub' : 'root'}>
          <div className={styles.mmLevel} data-level="root" inert={!!sub}>
            <ul className={styles.mmList}>
              {categories.map((c) => (
                <li key={c.slug}>
                  {c.children.length > 0 ? (
                    <button type="button" className={styles.mmRow} onClick={() => goTo(c.slug)} aria-label={`${c.name}: more`}>
                      {c.name} <Chevron />
                    </button>
                  ) : (
                    <Link href={`/shop/${c.slug}`} className={styles.mmRow} onClick={close}>
                      {c.name}
                    </Link>
                  )}
                </li>
              ))}
              <li>
                <Link href="/shop" className={styles.mmRow} onClick={close}>
                  Shop all
                </Link>
              </li>
            </ul>
            <ul className={styles.mmSmall}>
              <li>
                <Link href="/account" onClick={close}>
                  My account
                </Link>
              </li>
              <li>
                <Link href="/account/wishlist" onClick={close}>
                  Wishlist
                </Link>
              </li>
              {HELP_LINKS.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} onClick={close}>
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className={styles.mmLevel} data-level={sub?.slug ?? 'none'} inert={!sub}>
            {sub && (
              <>
                <button type="button" className={styles.mmBack} onClick={() => goTo(null)}>
                  <Chevron back /> Back
                </button>
                <p className={styles.mmTitle}>{sub.name}</p>
                <ul className={styles.mmList}>
                  <li>
                    <Link href={`/shop/${sub.slug}`} className={styles.mmRow} onClick={close}>
                      View all {sub.name.toLowerCase()}
                    </Link>
                  </li>
                  {sub.children.map((s) => (
                    <li key={s.slug}>
                      <Link href={`/shop/${s.slug}`} className={styles.mmRow} onClick={close}>
                        {s.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function Chevron({ back = false }: { back?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" style={back ? { transform: 'rotate(180deg)' } : undefined}>
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}
