import { getImageProps } from 'next/image';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { cloudinaryLoader, isCloudinaryUrl } from '@/lib/catalog/cloudinary-loader';
import { discountPercent, formatINR } from '@/lib/money';
import type { StripItem } from '@/server/home/strips';
import { StripMotion } from './StripMotion';
import styles from './marquee-strip.module.css';

type Props = {
  items: StripItem[];
  /** Small uppercase heading above the strip (category strips). */
  title?: string | null;
  /** "View all" link next to the heading. */
  href?: string | null;
  /** Seconds per full loop on wide screens. Phones use `mobileSpeed` (slower by default). */
  speed?: number;
  mobileSpeed?: number;
  direction?: 'left' | 'right';
  pauseOnHover?: boolean;
  /** Accessible name for the strip when it has no heading. */
  label?: string;
};

/**
 * A row of product cards that glides sideways forever. Pure CSS animation on a duplicated track (the copy is
 * hidden from screen readers and keyboard); StripMotion only pauses it off-screen and lets touch users swipe.
 * With reduced motion it becomes a normal swipeable row with scroll snap.
 */
export function MarqueeStrip({ items, title = null, href = null, speed = 50, mobileSpeed, direction = 'left', pauseOnHover = true, label }: Props) {
  if (!items.length) return null;
  const headingId = title ? `strip-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : undefined;
  const style = { '--strip-duration': `${speed}s`, '--strip-duration-mobile': `${mobileSpeed ?? Math.round(speed * 1.4)}s` } as CSSProperties;

  return (
    <section className={styles.strip} aria-labelledby={headingId} aria-label={headingId ? undefined : (label ?? 'Products')}>
      {title && (
        <div className={styles.head}>
          <h2 id={headingId} className={styles.title}>
            {title}
          </h2>
          {href && (
            <Link href={href} className={styles.viewAll}>
              View all<span className="visually-hidden"> {title}</span>
            </Link>
          )}
        </div>
      )}
      <StripMotion className={styles.viewport} pauseOnHover={pauseOnHover}>
        <div className={`${styles.track} ${direction === 'right' ? styles.right : ''}`} style={style} data-strip-track="">
          <ul className={styles.list}>
            {items.map((p, i) => (
              <li key={`${p.id}-${i}`}>
                <Card item={p} />
              </li>
            ))}
          </ul>
          {/* The copy that makes the loop seamless: not read out, not reachable with Tab (still clickable). */}
          <ul className={`${styles.list} ${styles.copy}`} aria-hidden="true">
            {items.map((p, i) => (
              <li key={`copy-${p.id}-${i}`}>
                <Card item={p} hidden />
              </li>
            ))}
          </ul>
        </div>
      </StripMotion>
    </section>
  );
}

/**
 * Same image pipeline as ProductImage (Next's optimiser / Cloudinary loader, srcset from `sizes`, lazy, 4:5
 * width/height so nothing jumps), but rendered on the server as a plain <img>: a strip has dozens of images and
 * none of them needs JavaScript in the browser.
 */
function StripImage({ src, alt }: { src: string; alt: string }) {
  const cloud = isCloudinaryUrl(src);
  const { props } = getImageProps({
    src,
    alt,
    width: 800,
    height: 1000,
    sizes: '(max-width: 760px) 160px, 260px',
    loader: cloud ? cloudinaryLoader : undefined,
    unoptimized: !cloud && !src.startsWith('/'),
    loading: 'lazy',
  });
  // eslint-disable-next-line @next/next/no-img-element -- props come from next/image's getImageProps
  return <img {...props} alt={alt} className={styles.img} />;
}

function Card({ item, hidden = false }: { item: StripItem; hidden?: boolean }) {
  const off = discountPercent(item.mrp, item.price);
  return (
    <Link href={`/product/${item.slug}`} className={styles.card} tabIndex={hidden ? -1 : undefined} draggable={false}>
      <span className={styles.media}>
        {item.image ? (
          <StripImage src={item.image.url} alt={hidden ? '' : item.image.alt} />
        ) : (
          <span className={styles.noImage} aria-hidden="true">
            MC.
          </span>
        )}
      </span>
      <span className={styles.meta}>
        <span className={styles.name}>{item.name}</span>
        <span className={styles.price}>
          <span className={(off ?? 0) > 0 ? styles.sale : undefined}>{formatINR(item.price)}</span>
          {(off ?? 0) > 0 && (
            <s className={styles.mrp}>
              <span className="visually-hidden">MRP </span>
              {formatINR(item.mrp)}
            </s>
          )}
        </span>
      </span>
      {item.color && <span className={styles.color}>{item.color}</span>}
    </Link>
  );
}
