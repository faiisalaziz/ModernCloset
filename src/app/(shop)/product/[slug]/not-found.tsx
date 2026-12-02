import Link from 'next/link';
import styles from '@/components/shop/shop.module.css';

export default function ProductNotFound() {
  return (
    <div className={styles.page}>
      <div className={styles.empty}>
        <h2>This product isn’t available</h2>
        <p>It may have sold through or been taken down. Have a look at what’s in the shop now.</p>
        <Link className="btn btn--solid" href="/shop">
          Browse all products
        </Link>
      </div>
    </div>
  );
}
