'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  defaultColorId,
  defaultSize,
  displayPrice,
  isSoldOut,
  sizeOptions,
  type PublicColor,
  type PublicVariant,
} from '@/lib/catalog/availability';
import type { SizeGuideTable } from '@/lib/catalog/size-units';
import { useRouter } from 'next/navigation';
import { cartStore } from '@/lib/cart/store';
import { discountPercent, formatINR } from '@/lib/money';
import { TAG_LABELS, type ShopTag } from '@/lib/shop/query';
import { Gallery } from './Gallery';
import { NotifyMe } from './NotifyMe';
import { WishlistHeart } from '@/components/wishlist/WishlistHeart';
import { Countdown } from './Countdown';
import { SizeGuideModal } from './SizeGuideModal';
import styles from './product.module.css';

export type ProductViewProps = {
  /** For the wishlist heart. */
  productId?: string;
  name: string;
  tags: ShopTag[];
  images: { url: string; alt: string; colorId: string | null }[];
  colors: PublicColor[];
  sizes: string[];
  variants: PublicVariant[];
  pricesIncludeGst: boolean;
  sizeGuide: { name: string; table: SizeGuideTable } | null;
  sizeGuideNote: string | null;
  /** A "Coming soon" product: no Add to bag until this time (the server refuses it anyway). */
  launchAt?: string | null;
  /** Server-rendered extras placed under the buttons (pincode box, accordions). */
  children?: ReactNode;
};

/** Images for a colour: that colour's own photos plus the shared ones; all photos if it has none. */
function imagesFor(images: ProductViewProps['images'], colorId: string | null) {
  const own = images.filter((i) => i.colorId === colorId || i.colorId === null);
  return (own.length ? own : images).map((i) => ({ url: i.url, alt: i.alt }));
}

export function ProductView({ productId, name, tags, images, colors, sizes, variants, pricesIncludeGst, sizeGuide, sizeGuideNote, launchAt = null, children }: ProductViewProps) {
  const comingSoon = !!launchAt && new Date(launchAt) > new Date();
  const [colorId, setColorId] = useState<string | null>(() => defaultColorId(colors));
  const options = useMemo(() => sizeOptions(variants, colorId, sizes), [variants, colorId, sizes]);
  const [size, setSize] = useState<string | null>(() => defaultSize(options));
  const [sizeError, setSizeError] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState<'add' | 'buy' | null>(null);
  const router = useRouter();
  const [showSticky, setShowSticky] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  const sizesRef = useRef<HTMLDivElement>(null);

  const color = colors.find((c) => c.id === colorId) ?? null;
  const chosen = options.find((o) => o.size === size && o.available) ?? null;
  const variant = chosen?.variant ?? null;
  const allSoldOut = isSoldOut(variants);
  const colorSoldOut = options.every((o) => !o.available);
  const price = displayPrice(variants, colorId, chosen ? size : null);
  const off = price ? discountPercent(price.mrp, price.price) : null;
  const soldOutSizes = options.filter((o) => o.variant && !o.available).map((o) => ({ id: o.variant!.id, size: o.size }));

  const pickColor = (id: string) => {
    setColorId(id);
    setStatus(null);
    // Keep the size when it's still available in the new colour.
    const next = sizeOptions(variants, id, sizes);
    const keep = next.find((o) => o.size === size && o.available);
    setSize(keep ? keep.size : defaultSize(next));
  };

  const pickSize = (s: string) => {
    setSize(s);
    setSizeError(false);
    setStatus(null);
  };

  // Sticky bar (phones): show once the main buttons have scrolled off the top of the screen.
  // A scroll check (once per frame) rather than an IntersectionObserver: a jump straight from below
  // the buttons to above them (Home/End keys, anchor links) never "crosses" them, so an observer misses it.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = actionsRef.current;
      if (el) setShowSticky(el.getBoundingClientRect().bottom < 0);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  const needSize = () => {
    setSizeError(true);
    setStatus(null);
    sizesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    sizesRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  };

  const add = async (buyNow: boolean) => {
    if (colorSoldOut || adding) return; // ignore double clicks while a request is in flight
    if (!variant) return needSize();
    setAdding(buyNow ? 'buy' : 'add');
    setStatus(null);
    // Only the variant and quantity are sent; the server looks up the price.
    const r = await cartStore.add(variant.id, 1);
    setAdding(null);
    if (!r.ok) {
      setStatus({ ok: false, text: r.error });
      return;
    }
    if (buyNow) router.push('/cart');
    else {
      setStatus({ ok: true, text: 'Added to your bag.' });
      cartStore.open();
    }
  };

  const buttonLabel = colorSoldOut ? 'Sold out' : 'Add to bag';
  const disabledLook = colorSoldOut || !variant;

  return (
    <div className={styles.main}>
      <Gallery images={imagesFor(images, colorId)} name={name} />

      <div className={styles.info}>
        <div>
          {(tags.length > 0 || allSoldOut) && (
            <div className={styles.badges}>
              {allSoldOut && <span className={`${styles.badge} ${styles.badgeOut}`}>Sold out</span>}
              {tags.map((t) => (
                <span key={t} className={`${styles.badge} ${styles[`badge_${t}`] ?? ''}`}>
                  {TAG_LABELS[t]}
                </span>
              ))}
            </div>
          )}
          <h1 className={styles.name}>{name}</h1>
        </div>

        {price && (
          <div className={styles.priceBlock}>
            <p className={styles.prices}>
              {price.from && <span className={styles.from}>From</span>}
              <span className={`${styles.price} ${off !== null ? styles.priceSale : ''}`}>{formatINR(price.price)}</span>
              {off !== null && (
                <>
                  <span className={styles.mrp}>
                    <span className="visually-hidden">MRP </span>
                    {formatINR(price.mrp)}
                  </span>
                  <span className={styles.off}>{off}% off</span>
                </>
              )}
            </p>
            {pricesIncludeGst && <p className={styles.taxNote}>Inclusive of all taxes</p>}
          </div>
        )}

        {colors.length > 0 && (
          <div className={styles.selector} role="group" aria-labelledby="colour-title">
            <div className={styles.selectorHead}>
              <span id="colour-title" className={styles.selectorTitle}>
                Colour <span>{color?.name}</span>
              </span>
            </div>
            {colors.length > 1 ? (
              <div className={styles.swatches}>
                {colors.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={styles.swatch}
                    aria-pressed={c.id === colorId}
                    aria-label={`${c.name}${c.soldOut ? ' (sold out)' : ''}`}
                    title={c.name}
                    data-out={c.soldOut}
                    onClick={() => pickColor(c.id)}
                  >
                    <i style={{ background: c.hex }} />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )}

        <div ref={sizesRef} className={styles.selector} role="group" aria-labelledby="size-title" aria-describedby={sizeError ? 'size-error' : undefined}>
          <div className={styles.selectorHead}>
            <span id="size-title" className={styles.selectorTitle}>
              Size {size && chosen && <span>{size}</span>}
            </span>
            {sizeGuide ? <SizeGuideModal guide={sizeGuide} /> : null}
          </div>
          <div className={`${styles.sizes} ${sizeError ? styles.shake : ''}`}>
            {options.map((o) => (
              <button
                key={o.size}
                type="button"
                className={styles.size}
                aria-pressed={o.size === size && o.available}
                // Not "disabled": sold-out sizes stay reachable by keyboard and are read out as sold out.
                aria-disabled={!o.available || undefined}
                aria-label={o.available ? `Size ${o.size}${o.label ? `, ${o.label.toLowerCase()}` : ''}` : `Size ${o.size}, ${o.variant ? 'sold out' : 'not available in this colour'}`}
                onClick={() => o.available && pickSize(o.size)}
              >
                {o.size}
              </button>
            ))}
          </div>
          {sizeError && (
            <p id="size-error" className={styles.sizeError} role="alert">
              Please choose a size first.
            </p>
          )}
          {chosen?.label && <p className={styles.lowStock}>{chosen.label}</p>}
          {!sizeGuide && sizeGuideNote && <p className={styles.sizeNote}>{sizeGuideNote}</p>}
        </div>

        {comingSoon ? (
          <div className={styles.box} aria-labelledby="drop-title">
            <p id="drop-title" className={styles.boxTitle}>
              Coming soon
            </p>
            <Countdown to={launchAt!} className={styles.countdown} />
            <NotifyMe
              key={`drop-${colorId ?? 'none'}`}
              soldOut={options.filter((o) => o.variant).map((o) => ({ id: o.variant!.id, size: o.size }))}
              colorName={colors.length > 1 ? (color?.name ?? null) : null}
              drop
            />
          </div>
        ) : (
        <div ref={actionsRef} className={styles.actions}>
          <button
            type="button"
            className="btn btn--solid"
            aria-disabled={disabledLook || adding !== null}
            aria-busy={adding === 'add'}
            disabled={colorSoldOut}
            onClick={() => void add(false)}
          >
            {adding === 'add' ? 'Adding…' : buttonLabel}
          </button>
          <button
            type="button"
            className="btn"
            aria-disabled={disabledLook || adding !== null}
            aria-busy={adding === 'buy'}
            disabled={colorSoldOut}
            onClick={() => void add(true)}
          >
            {adding === 'buy' ? 'One moment…' : 'Buy now'}
          </button>
        </div>
        )}
        {status && (
          <p className={`${styles.status} ${status.ok ? styles.statusOk : styles.statusBad}`} role={status.ok ? 'status' : 'alert'}>
            {status.text}
          </p>
        )}

        {productId && (
          <div style={{ marginTop: 12 }}>
            <WishlistHeart productId={productId} productName={name} large />
          </div>
        )}

        {!comingSoon && <NotifyMe key={colorId ?? 'none'} soldOut={soldOutSizes} colorName={colors.length > 1 ? (color?.name ?? null) : null} />}

        {children}
      </div>

      <div className={styles.stickyBar} data-show={showSticky && !comingSoon} inert={!showSticky || comingSoon}>
        <div className={styles.stickyInfo}>
          <b>{name}</b>
          {price && formatINR(price.price)}
          {chosen ? ` · Size ${size}` : ''}
        </div>
        <button
          type="button"
          className="btn btn--solid"
          aria-disabled={disabledLook}
          disabled={colorSoldOut}
          onClick={() => void add(false)}
        >
          {colorSoldOut ? 'Sold out' : adding === 'add' ? 'Adding…' : variant ? 'Add to bag' : 'Choose size'}
        </button>
      </div>
    </div>
  );
}
