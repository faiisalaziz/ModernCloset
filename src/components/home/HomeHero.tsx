import Link from 'next/link';
import { ProductImage } from '@/components/shop/ProductImage';
import type { HomeContent } from '@/server/content/content';
import styles from './home.module.css';

type Photo = { url: string; alt: string };

/**
 * Top of the home page: a large heading and one underlined "Shop now" beside two of our own product photos
 * (photo first, then the text, on phones). The wording comes from Admin › Homepage (hero banner) when one is live.
 */
export function HomeHero({ content, photos }: { content: HomeContent['hero']; photos: Photo[] }) {
  const eyebrow = content ? content.eyebrow : 'New season';
  const heading = content ? [content.heading1, content.heading2].filter(Boolean).join(' ') : 'Outerwear for every day';
  const lede = content ? content.lede : 'Jackets, puffers and layers in small, considered drops.';
  const cta = content ?? { ctaLabel: 'Shop now', ctaUrl: '/shop' };
  const external = !cta.ctaUrl.startsWith('/');
  const shown = photos.slice(0, 2);

  return (
    <section className={styles.hero} aria-labelledby="home-hero-title" data-photos={shown.length}>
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
      {shown.length > 0 && (
        <div className={styles.heroPhotos}>
          {shown.map((p, i) => (
            <div key={p.url} className={styles.heroPhoto}>
              <ProductImage src={p.url} alt={i === 0 ? p.alt : ''} priority={i === 0} sizes="(max-width: 760px) 100vw, (max-width: 900px) 50vw, 34vw" />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
