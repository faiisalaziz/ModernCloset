import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/account/account.module.css';
import { ProductCard } from '@/components/shop/ProductCard';
import shop from '@/components/shop/shop.module.css';
import { requireUser } from '@/server/auth/session';
import { wishlistCards } from '@/server/wishlist/wishlist';

export const metadata: Metadata = { title: 'Wishlist', robots: { index: false, follow: false } };

export default async function WishlistPage() {
  const user = await requireUser({ redirect: true });
  const cards = await wishlistCards(user.id); // only this customer's list, only products still in the shop
  return (
    <>
      <h1 className={styles.title}>Wishlist</h1>
      {cards.length === 0 ? (
        <section className={styles.section}>
          <p style={{ marginTop: 0 }}>Nothing saved yet. Tap the heart on any product to keep it here.</p>
          <Link href="/shop" className="btn btn--solid">
            Browse the shop
          </Link>
        </section>
      ) : (
        <>
          <p className={styles.hint}>
            {cards.length} saved item{cards.length === 1 ? '' : 's'}. Tap the heart to remove one; open a product to choose your size.
          </p>
          <ul className={shop.grid} style={{ listStyle: 'none', padding: 0 }}>
            {cards.map((p) => (
              <li key={p.id}>
                <ProductCard product={p} headingLevel={2} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
