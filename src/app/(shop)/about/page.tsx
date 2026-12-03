import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/content/content.module.css';

export const metadata: Metadata = {
  title: 'About us',
  description: 'Modern Closet makes men’s clothing for the way you actually live: fewer, better pieces that mix, match and last.',
  alternates: { canonical: '/about' },
};

export default function AboutPage() {
  return (
    <div className={styles.page}>
      <p className={styles.eyebrow}>About · Since 2026</p>
      <h1 className={styles.title}>
        Fewer, <em>better</em> pieces.
      </h1>
      <p className={styles.lede}>
        Modern Closet is a men’s clothing store built in 2026 for people who dress with purpose. Fashion should feel effortless, look intentional and never go out of style.
      </p>

      <div className={styles.prose}>
        <p>
          We started with a simple frustration: wardrobes full of clothes and nothing to wear. So we make a tight edit of jackets, tees, shirts, bottoms and accessories in a palette where every
          piece plays well with the rest. Buy less, wear it more.
        </p>
        <p>
          {/* TODO (owner): replace with your real story: who you are, where you’re based, how the clothes are made. */}
          Every piece is chosen for the fabric, the fit and how it feels on the tenth wear, not just the first. We release new drops in small batches, so what you buy doesn’t end up on everyone else.
        </p>
      </div>

      <div className={styles.pillars}>
        <div>
          <b>Considered cuts</b>
          Silhouettes designed to sit right on every day of the week.
        </div>
        <div>
          <b>Mix &amp; match</b>
          A palette built so every piece plays well with the rest.
        </div>
        <div>
          <b>Made to last</b>
          Quality fabrics chosen to outlive the trend cycle.
        </div>
        <div>
          <b>New drops</b>
          Fresh arrivals, released in small, intentional batches.
        </div>
      </div>

      <div className={styles.prose}>
        <h2>Online and in store</h2>
        <p>
          Shop online with delivery across India, or come and try things on at one of <Link href="/stores">our stores</Link>. Questions? <Link href="/contact">Talk to us</Link>.
        </p>
      </div>

      <div className={styles.cta}>
        <Link className="btn btn--solid" href="/shop">
          Explore the collection
        </Link>
        <Link className="btn" href="/stores">
          Find a store
        </Link>
      </div>
    </div>
  );
}
