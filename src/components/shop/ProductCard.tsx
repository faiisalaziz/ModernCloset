import Link from "next/link";
import { discountPercent, formatINR } from "@/lib/money";
import { TAG_LABELS } from "@/lib/shop/query";
import type { ProductCardData } from "@/server/shop/listing";
import { Countdown } from "@/components/product/Countdown";
import { Stars } from "@/components/reviews/Stars";
import { WishlistHeart } from "@/components/wishlist/WishlistHeart";
import { ProductImage } from "./ProductImage";
import styles from "./shop.module.css";

const MAX_DOTS = 5;

export function ProductCard({
  product,
  priority = false,
  headingLevel = 3,
}: {
  product: ProductCardData;
  priority?: boolean;
  /** 2 when the cards sit right under the page's h1 (shop, search, wishlist); 3 under a section h2. */
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const [cover, second] = product.images;
  const off = discountPercent(product.mrp, product.price);
  const extraColors = product.colors.length - MAX_DOTS;

  return (
    <div className={styles.cardWrap}>
      <Link
        href={`/product/${product.slug}`}
        className={`${styles.card} ${product.soldOut && !product.comingSoonAt ? styles.soldOut : ""}`}
      >
        <div className={styles.media}>
          {(product.tags.length > 0 || product.comingSoonAt || off !== null) && (
            <div className={styles.badges}>
              {product.comingSoonAt && (
                <span className={`${styles.badge} ${styles.badge_SOON}`}>
                  Coming soon
                </span>
              )}
              {off !== null && !product.comingSoonAt && (
                <span className={`${styles.badge} ${styles.badge_SALE}`}>Sale</span>
              )}
              {product.tags.map((t) => (
                <span
                  key={t}
                  className={`${styles.badge} ${styles[`badge_${t}`] ?? ""}`}
                >
                  {TAG_LABELS[t]}
                </span>
              ))}
            </div>
          )}
          {cover ? (
            <>
              <ProductImage
                src={cover.url}
                alt={cover.alt}
                priority={priority}
              />
              {second && (
                <ProductImage src={second.url} alt="" className={styles.alt} />
              )}
            </>
          ) : (
            <div className={styles.noImage} aria-hidden="true">
              MC.
            </div>
          )}
          {product.comingSoonAt ? (
            <Countdown
              to={product.comingSoonAt}
              compact
              className={styles.soldOutTag}
            />
          ) : (
            product.soldOut && (
              <span className={styles.soldOutTag}>Sold out</span>
            )
          )}
        </div>
        <div className={styles.info}>
          <Heading className={styles.name}>{product.name}</Heading>
          {product.ratingCount > 0 && (
            <Stars
              average={product.ratingAverage}
              count={product.ratingCount}
              size={12}
            />
          )}
          <p className={styles.prices} style={{ margin: 0 }}>
            <span className={`${styles.now} ${off !== null ? styles.nowSale : ""}`}>{formatINR(product.price)}</span>
            {off !== null && (
              <>
                <span className={styles.mrp}>
                  <span className="visually-hidden">MRP </span>
                  {formatINR(product.mrp)}
                </span>
                <span className={styles.off}>{off}% off</span>
              </>
            )}
          </p>
          {product.colors.length > 0 && (
            <ul
              className={styles.dots}
              aria-label={`Colours: ${product.colors.map((c) => c.name).join(", ")}`}
            >
              {product.colors.slice(0, MAX_DOTS).map((c) => (
                <li
                  key={c.name}
                  className={styles.dot}
                  style={{ background: c.hex }}
                  title={c.name}
                />
              ))}
              {extraColors > 0 && <li>+{extraColors}</li>}
            </ul>
          )}
        </div>
      </Link>
      <WishlistHeart productId={product.id} productName={product.name} />
    </div>
  );
}
