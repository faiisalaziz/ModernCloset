import Link from 'next/link';
import styles from '@/components/shop/shop.module.css';

export default function ShopNotFound() {
  return (
    <div className={styles.page}>
      <div className={styles.empty}>
        <h2>We couldn’t find that page</h2>
        <p>This category may have moved or no longer exists.</p>
        <Link className="btn btn--solid" href="/shop">
          Browse all products
        </Link>
      </div>
    </div>
  );
}
