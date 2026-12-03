'use client';

/* eslint-disable @next/next/no-img-element -- small thumbnails already resized by Cloudinary */
import Link from 'next/link';
import { useState } from 'react';
import { imageUrl } from '@/lib/catalog/image-rules';
import { isCloudinaryUrl } from '@/lib/catalog/cloudinary-loader';
import { cartStore } from '@/lib/cart/store';
import type { CartLine, CartView } from '@/lib/cart/types';
import { formatINR } from '@/lib/money';
import styles from './cart.module.css';

const thumb = (url: string) => (isCloudinaryUrl(url) ? imageUrl(url, 'w_240,h_300,c_fill,g_auto') : url);

/** One cart line: photo, name, size and colour, unit price, stepper, line total, remove, and any problem. */
function Line({ line, busy, big, onNavigate }: { line: CartLine; busy: boolean; big: boolean; onNavigate?: () => void }) {
  const ok = line.status === 'ok';
  const href = `/product/${line.slug}`;
  const atMax = line.quantity >= line.maxQuantity;
  return (
    <li className={`${styles.line} ${big ? styles.lineBig : ''} ${busy ? styles.lineBusy : ''}`} aria-busy={busy}>
      <Link href={href} className={styles.thumb} onClick={onNavigate} tabIndex={-1} aria-hidden="true">
        {line.image ? <img src={thumb(line.image.url)} alt="" width={120} height={150} loading="lazy" /> : <span className={styles.thumbEmpty}>MC.</span>}
      </Link>
      <div className={styles.lineMain}>
        <div className={styles.lineTop}>
          <Link href={href} className={styles.lineName} onClick={onNavigate}>
            {line.productName}
          </Link>
          <span className={styles.lineTotal}>{ok ? formatINR(line.lineTotal) : '—'}</span>
        </div>
        <span className={styles.lineMeta}>
          Size {line.size} · {line.color}
        </span>
        <span className={styles.unit}>
          {formatINR(line.unitPrice)} each
          {line.mrp > line.unitPrice && <s aria-label={`MRP ${formatINR(line.mrp)}`}>{formatINR(line.mrp)}</s>}
        </span>
        <div className={styles.lineBottom}>
          {ok ? (
            <div className={styles.stepper} role="group" aria-label={`Quantity of ${line.productName}`}>
              <button
                type="button"
                aria-label="Decrease quantity"
                disabled={busy || line.quantity <= 1}
                onClick={() => void cartStore.setQuantity(line.id, line.quantity - 1)}
              >
                −
              </button>
              <output aria-live="polite">{line.quantity}</output>
              <button type="button" aria-label="Increase quantity" disabled={busy || atMax} onClick={() => void cartStore.setQuantity(line.id, line.quantity + 1)}>
                +
              </button>
            </div>
          ) : (
            <span className={styles.lineMeta}>Qty {line.quantity}</span>
          )}
          <button type="button" className={styles.remove} disabled={busy} onClick={() => void cartStore.remove(line.id)}>
            Remove
          </button>
        </div>
        {ok && atMax && line.maxQuantity > 0 && (
          <span className={styles.limit}>{line.lowStock !== null && line.lowStock <= line.quantity ? `Only ${line.lowStock} left` : `Limit ${line.maxQuantity} per order`}</span>
        )}
        {line.message && (
          <p className={`${styles.lineMessage} ${ok ? '' : styles.lineMessageBad}`} role="status">
            {line.message}
          </p>
        )}
      </div>
    </li>
  );
}

export function CartLines({ cart, busy, big = false, onNavigate }: { cart: CartView; busy: ReadonlySet<string>; big?: boolean; onNavigate?: () => void }) {
  return (
    <ul className={styles.lines} aria-label="Items in your bag">
      {cart.lines.map((l) => (
        <Line key={l.id} line={l} busy={busy.has(l.id) || busy.has('clear')} big={big} onNavigate={onNavigate} />
      ))}
    </ul>
  );
}

/** What changed since the shopper last looked, and what to do about it. */
export function CartBanner({ cart, busy }: { cart: CartView; busy: ReadonlySet<string> }) {
  if (cart.problems.length === 0) return null;
  const gone = cart.lines.filter((l) => l.status !== 'ok');
  return (
    <div className={styles.banner} role="alert">
      <b>Some things in your bag changed</b>
      <ul>
        {cart.problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <div className={styles.bannerActions}>
        {gone.length > 0 && (
          <button
            type="button"
            className={`btn ${styles.small}`}
            disabled={busy.size > 0}
            onClick={async () => {
              for (const l of gone) await cartStore.remove(l.id);
            }}
          >
            Remove unavailable {gone.length === 1 ? 'item' : 'items'}
          </button>
        )}
        {cart.needsAcknowledgement && (
          <button type="button" className={`btn btn--solid ${styles.small}`} disabled={busy.has('ack')} onClick={() => void cartStore.acknowledge()}>
            Got it
          </button>
        )}
      </div>
    </div>
  );
}

/** Apply or remove a coupon. Every rule is checked on the server; this only shows its answer. */
export function CouponBox({ cart, busy }: { cart: CartView; busy: boolean }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (cart.coupon) {
    return (
      <div className={styles.coupon}>
        <div className={styles.couponApplied}>
          <span>
            <b>{cart.coupon.code}</b> applied · you save {formatINR(cart.coupon.discount)}
          </span>
          <button type="button" className={styles.linkButton} disabled={busy} onClick={() => void cartStore.removeCoupon()}>
            Remove
          </button>
        </div>
        {cart.coupon.note && <p className={styles.note}>{cart.coupon.note}</p>}
      </div>
    );
  }
  return (
    <form
      className={styles.coupon}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!code.trim()) return;
        setError(null);
        const r = await cartStore.applyCoupon(code.trim());
        if (r.ok) setCode('');
        else setError(r.error);
      }}
    >
      <label htmlFor="coupon">Coupon code</label>
      <div className={styles.couponRow}>
        <input id="coupon" className={styles.input} value={code} onChange={(e) => setCode(e.target.value)} maxLength={20} autoComplete="off" aria-invalid={!!error} aria-describedby={error ? 'coupon-error' : undefined} />
        <button type="submit" className={`btn ${styles.small}`} disabled={busy || !code.trim()}>
          {busy ? 'Checking…' : 'Apply'}
        </button>
      </div>
      {(error ?? cart.couponNotice) && (
        <p id="coupon-error" className={styles.couponError} role="alert">
          {error ?? cart.couponNotice}
        </p>
      )}
    </form>
  );
}

/** Subtotal, shipping, free-shipping progress, GST note and estimated total. All from the server. */
const NOTHING_BUSY: ReadonlySet<string> = new Set();

export function CartSummary({ cart, coupon = false, busy = NOTHING_BUSY }: { cart: CartView; coupon?: boolean; busy?: ReadonlySet<string> }) {
  const pct = cart.freeShippingFrom ? Math.min(100, Math.round((cart.subtotal / cart.freeShippingFrom) * 100)) : 0;
  return (
    <div className={styles.summary}>
      {cart.amountToFreeShipping > 0 && (
        <div className={styles.progress}>
          <span>
            Add <b>{formatINR(cart.amountToFreeShipping)}</b> more for free shipping
          </span>
          <div className={styles.bar} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progress to free shipping">
            <span style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}
      {cart.subtotal > 0 && cart.shipping === 0 && cart.freeShippingFrom !== null && <span className={styles.freeTag}>You’ve unlocked free shipping.</span>}
      {coupon && cart.lines.length > 0 && <CouponBox cart={cart} busy={busy.has('coupon')} />}
      <div className={styles.row}>
        <span>Subtotal</span>
        <span>{formatINR(cart.subtotal)}</span>
      </div>
      {cart.discount > 0 && (
        <div className={`${styles.row} ${styles.discountRow}`}>
          <span>Coupon {cart.coupon?.code}</span>
          <span>− {formatINR(cart.discount)}</span>
        </div>
      )}
      <div className={styles.row}>
        <span>Estimated shipping</span>
        <span className={cart.shipping === 0 && cart.subtotal > 0 ? styles.freeTag : undefined}>{cart.subtotal === 0 ? '—' : cart.shipping === 0 ? 'Free' : formatINR(cart.shipping)}</span>
      </div>
      <div className={`${styles.row} ${styles.totalRow}`}>
        <span>Estimated total</span>
        <span>{formatINR(cart.total)}</span>
      </div>
      <p className={styles.note}>
        {cart.pricesIncludeGst ? 'Prices include GST.' : 'GST is added at checkout.'} Shipping may vary by pincode; the final amount is confirmed at checkout.
      </p>
      {cart.canCheckout ? (
        <Link href="/checkout" className={`btn btn--solid ${styles.checkout}`} onClick={() => cartStore.close()}>
          Continue to checkout
        </Link>
      ) : (
        <button type="button" className={`btn btn--solid ${styles.checkout}`} disabled>
          Continue to checkout
        </button>
      )}
      {!cart.canCheckout && cart.lines.length > 0 && <p className={styles.note}>Sort out the changes above to continue.</p>}
    </div>
  );
}

export function CartError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <div className={styles.error} role="alert">
      <span>{error}</span>
      <button type="button" aria-label="Dismiss" onClick={() => cartStore.dismissError()}>
        ×
      </button>
    </div>
  );
}

export function EmptyCart({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className={styles.empty}>
      <h3>Your bag is empty</h3>
      <p>Find something you’ll wear on repeat.</p>
      <Link className="btn btn--solid" href="/shop" onClick={onNavigate}>
        Start shopping
      </Link>
    </div>
  );
}
