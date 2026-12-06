'use client';

import Link from 'next/link';
import { useEffect, useState, type FocusEvent } from 'react';
import { ProductImage } from '@/components/shop/ProductImage';
import type { MenuCategory } from '@/server/shop/menu';
import styles from './header.module.css';

/**
 * Desktop category menu (hidden below 900px, where MobileMenu takes over). Each category is a normal link; its
 * panel opens on hover and while keyboard focus is inside the item, so Tab moves from the link into the panel.
 * Escape closes the open panel (opened by hover or focus) and returns keyboard focus to its category link
 * (WCAG 1.4.13: content on hover or focus is dismissible without moving the pointer).
 */
export function MegaMenu({ categories }: { categories: MenuCategory[] }) {
  const [closed, setClosed] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const item = document.querySelector<HTMLElement>('[data-menu-item]:focus-within, [data-menu-item]:hover');
      if (!item?.dataset.menuItem) return;
      setClosed(item.dataset.menuItem);
      if (item.contains(document.activeElement)) item.querySelector<HTMLElement>('a')?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const reopen = (slug: string) => () => setClosed((c) => (c === slug ? null : c));
  const onBlur = (slug: string) => (e: FocusEvent<HTMLLIElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) reopen(slug)();
  };

  return (
    <nav aria-label="Main" className={styles.mega}>
      <ul className={styles.megaList}>
        {categories.map((c) => (
          <li key={c.slug} className={styles.megaItem} data-menu-item={c.slug} data-closed={closed === c.slug} onMouseLeave={reopen(c.slug)} onBlur={onBlur(c.slug)}>
            <Link href={`/shop/${c.slug}`} className={styles.megaLink}>
              {c.name}
            </Link>
            <div className={styles.panel}>
              <div className={styles.panelInner}>
                <div className={styles.panelCol}>
                  <p className={styles.panelHeading}>{c.name}</p>
                  <ul>
                    <li>
                      <Link href={`/shop/${c.slug}`}>View all {c.name.toLowerCase()}</Link>
                    </li>
                    {c.children.map((s) => (
                      <li key={s.slug}>
                        <Link href={`/shop/${s.slug}`}>{s.name}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className={styles.panelCol}>
                  <p className={styles.panelHeading}>Shop by</p>
                  <ul>
                    <li>
                      <Link href={`/shop/${c.slug}?sort=newest`}>New arrivals</Link>
                    </li>
                    <li>
                      <Link href={`/shop/${c.slug}?sort=price_asc`}>Price: low to high</Link>
                    </li>
                    <li>
                      <Link href="/shop">All products</Link>
                    </li>
                  </ul>
                </div>
                {c.image && (
                  <Link href={`/shop/${c.slug}`} className={styles.panelFeature} tabIndex={-1} aria-hidden="true">
                    <ProductImage src={c.image.url} alt="" sizes="220px" />
                    <span>{c.name}</span>
                  </Link>
                )}
              </div>
            </div>
          </li>
        ))}
        <li className={styles.megaItem}>
          <Link href="/shop" className={styles.megaLink}>
            Shop all
          </Link>
        </li>
      </ul>
    </nav>
  );
}
