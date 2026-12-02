'use client';

import { useEffect, useState } from 'react';
import { ProductCard } from '@/components/shop/ProductCard';
import type { ProductCardData } from '@/server/shop/listing';
import styles from './product.module.css';

const KEY = 'mc:recent';
const MAX = 12;

function readList(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string' && /^[a-z0-9-]{1,80}$/.test(s)) : [];
  } catch {
    return [];
  }
}

/**
 * Remembers this product on this device (slugs only, in localStorage) and shows the others.
 * Card details come fresh from the server, so prices and sold-out states are current.
 */
export function RecentlyViewed({ slug }: { slug: string }) {
  const [products, setProducts] = useState<ProductCardData[]>([]);

  useEffect(() => {
    const previous = readList().filter((s) => s !== slug);
    try {
      window.localStorage.setItem(KEY, JSON.stringify([slug, ...previous].slice(0, MAX)));
    } catch {
      /* storage unavailable */
    }
    const others = previous.slice(0, 8);
    if (others.length === 0) return;
    const controller = new AbortController();
    fetch(`/api/products/cards?slugs=${others.join(',')}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : { products: [] }))
      .then((d: { products?: ProductCardData[] }) => setProducts(d.products ?? []))
      .catch(() => {});
    return () => controller.abort();
  }, [slug]);

  if (products.length === 0) return null;
  return (
    <section className={styles.strip} aria-labelledby="recent-title">
      <h2 id="recent-title" className={styles.stripTitle}>
        Recently <em>viewed</em>
      </h2>
      <ul className={styles.row}>
        {products.map((p) => (
          <li key={p.id}>
            <ProductCard product={p} />
          </li>
        ))}
      </ul>
    </section>
  );
}
