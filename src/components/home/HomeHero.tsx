import Link from 'next/link';
import { ProductImage } from '@/components/shop/ProductImage';
import type { HomeContent } from '@/server/content/content';
import styles from './home.module.css';

type Photo = { url: string; alt: string };

/**
 * Top of the home page: one of our own product photos across the full width, with a large heading and one
 * underlined "Shop now" on top of it (below it on phones). The wording comes from Admin › Homepage (hero banner)
 * when one is live.
 */
export function HomeHero({ content, photos }: { content: HomeContent['hero']; photos: Photo[] }) {
  const eyebrow = content ? content.eyebrow : 'New season';
  const heading = content ? [content.heading1, content.heading2].filter(Boolean).join(' ') : 'Outerwear for every day';
  const lede = content ? content.lede : 'Jackets, puffers and layers in small, considered drops.';
  const cta = content ?? { ctaLabel: 'Shop now', ctaUrl: '/shop' };
  const external = !cta.ctaUrl.startsWith('/');
  const photo = photos[0] ?? null;

  return (
    <section className={styles.hero} aria-labelledby="home-hero-title" data-photos={photo ? 1 : 0}>
      {photo && (
        <div className={styles.heroPhoto}>
          <ProductImage src={photo.url} alt={photo.alt} priority sizes="100vw" />
        </div>
      )}
      <div className={styles.heroText}>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 id="home-hero-title" className={styles.heroTitle}>
          {heading}
        </h1>
        {lede && <p className={styles.heroLede}>{lede}</p>}
        {external ? (
          <a className={`text-link ${styles.heroCta}`} href={cta.ctaUrl} rel="noopener noreferrer">
            {cta.ctaLabel}
          </a>
        ) : (
          <Link className={`text-link ${styles.heroCta}`} href={cta.ctaUrl}>
            {cta.ctaLabel}
          </Link>
        )}
      </div>
    </section>
  );
}
