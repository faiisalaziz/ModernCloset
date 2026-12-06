import Link from 'next/link';
import { ProductImage } from '@/components/shop/ProductImage';
import { discountPercent, formatINR } from '@/lib/money';
import type { StripItem } from '@/server/home/strips';
import styles from './home.module.css';

/** "New arrivals": a row of product cards. Swipe sideways on phones (scroll snap), four and a bit on desktop. */
export function ProductRow({ title, href, items }: { title: string; href: string; items: StripItem[] }) {
  if (!items.length) return null;
  return (
    <section className={styles.row} aria-labelledby="row-new">
      <div className={styles.rowHead}>
        <h2 id="row-new" className={styles.rowTitle}>
          {title}
        </h2>
        <Link href={href} className="text-link">
          View all<span className="visually-hidden"> {title.toLowerCase()}</span>
        </Link>
      </div>
      <ul className={styles.rowList}>
        {items.map((p) => {
          const off = discountPercent(p.mrp, p.price);
          return (
            <li key={p.id}>
              <Link href={`/product/${p.slug}`} className={styles.rowCard}>
                <span className={styles.rowMedia}>{p.image && <ProductImage src={p.image.url} alt={p.image.alt} sizes="(max-width: 760px) 46vw, 23vw" />}</span>
                <span className={styles.rowName}>{p.name}</span>
                <span className={styles.rowPrice}>
                  <span className={off !== null ? styles.sale : undefined}>{formatINR(p.price)}</span>
                  {off !== null && (
                    <s className={styles.mrp}>
                      <span className="visually-hidden">MRP </span>
                      {formatINR(p.mrp)}
                    </s>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
