'use client';

/* eslint-disable @next/next/no-img-element -- small thumbnails already resized by Cloudinary */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { imageUrl } from '@/lib/catalog/image-rules';
import { isCloudinaryUrl } from '@/lib/catalog/cloudinary-loader';
import { cartStore, useCart } from '@/lib/cart/store';
import type { CheckoutError, CheckoutQuote, CreateOrderResponse, QuoteResponse } from '@/lib/checkout/types';
import { addressSchema, contactSchema } from '@/lib/checkout/validation';
import { formatINR } from '@/lib/money';
import styles from './checkout.module.css';

export type SavedAddress = { id: string; fullName: string; phone: string; line1: string; line2: string | null; landmark: string | null; city: string; state: string; pincode: string; isDefault: boolean };

type Props = {
  user: { email: string; phone: string | null; verified: boolean } | null;
  savedAddresses: SavedAddress[];
  states: string[];
};

const EMPTY = { fullName: '', phone: '', line1: '', line2: '', landmark: '', city: '', state: '', pincode: '' };
const KEY = 'mc:checkout-key';

function checkoutKey(): string {
  try {
    const k = sessionStorage.getItem(KEY);
    if (k) return k;
    const fresh = crypto.randomUUID();
    sessionStorage.setItem(KEY, fresh);
    return fresh;
  } catch {
    return crypto.randomUUID();
  }
}

const thumb = (url: string | null) => (url && isCloudinaryUrl(url) ? imageUrl(url, 'w_104,h_130,c_fill') : url);

export function CheckoutForm({ user, savedAddresses, states }: Props) {
  const router = useRouter();
  const { cart } = useCart();
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const defaultSaved = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0];
  const [addressMode, setAddressMode] = useState<string>(defaultSaved?.id ?? 'new');
  const [addr, setAddr] = useState(EMPTY);
  const [saveAddress, setSaveAddress] = useState(!!user && savedAddresses.length === 0);
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [quoteError, setQuoteError] = useState<CheckoutError | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<CheckoutError | null>(null);
  const [changed, setChanged] = useState<{ before: CheckoutQuote; after: CheckoutQuote } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const lastQuoteFor = useRef('');
  const inFlight = useRef(false); // state updates too late to stop a fast double click

  const saved = savedAddresses.find((a) => a.id === addressMode) ?? null;
  const pincode = saved ? saved.pincode : addr.pincode;
  const state = saved ? saved.state : addr.state;

  useEffect(() => {
    void cartStore.refresh();
  }, []);

  const fetchQuote = useCallback(async (pin: string, st: string, force = false) => {
    const key = `${pin}|${st}`;
    if (!force && key === lastQuoteFor.current) return;
    lastQuoteFor.current = key;
    setQuoting(true);
    try {
      const res = await fetch('/api/checkout/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(st ? { pincode: pin, state: st } : { pincode: pin }) });
      const data = (await res.json()) as QuoteResponse;
      if (key !== lastQuoteFor.current) return; // a newer request is on its way
      if (data.ok) {
        setQuote((old) => {
          // The bag changed elsewhere (another tab) since the last quote: say so.
          if (old && old.fingerprint !== data.quote.fingerprint && force) setChanged({ before: old, after: data.quote });
          return data.quote;
        });
        setQuoteError(null);
      } else {
        setQuote(null);
        setQuoteError(data);
      }
    } catch {
      setQuoteError({ ok: false, code: 'CONFLICT', error: 'Couldn’t reach the server. Please check your connection.' });
    } finally {
      setQuoting(false);
    }
  }, []);

  // Check the pincode as soon as it has 6 digits (and again when the state changes).
  useEffect(() => {
    if (!/^[1-9]\d{5}$/.test(pincode)) {
      lastQuoteFor.current = '';
      return;
    }
    const t = setTimeout(() => void fetchQuote(pincode, state), 250);
    return () => clearTimeout(t);
  }, [pincode, state, fetchQuote]);

  // Coming back from another tab: re-check prices and stock.
  useEffect(() => {
    const onFocus = () => {
      if (/^[1-9]\d{5}$/.test(pincode)) void fetchQuote(pincode, state, true);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [pincode, state, fetchQuote]);

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const v = k === 'pincode' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value;
    setAddr((a) => ({ ...a, [k]: v }));
    setFields((f) => ({ ...f, [`address.${k}`]: '' }));
  };

  const place = async (useQuote: CheckoutQuote | null = quote) => {
    if (inFlight.current || placing || !useQuote) return;
    // Quick check here; the server checks everything again.
    const problems: Record<string, string> = {};
    const c = contactSchema.safeParse({ email, phone });
    if (!c.success) for (const i of c.error.issues) problems[`contact.${String(i.path[0])}`] ??= i.message;
    if (!saved) {
      const a = addressSchema.safeParse({ ...addr, line2: addr.line2 || undefined, landmark: addr.landmark || undefined });
      if (!a.success) for (const i of a.error.issues) problems[`address.${String(i.path[0])}`] ??= i.message;
    }
    if (Object.keys(problems).length) {
      setFields(problems);
      setError({ ok: false, code: 'INVALID', error: 'Please check the highlighted fields.' });
      return;
    }
    inFlight.current = true;
    setPlacing(true);
    setError(null);
    setFields({});
    const body = {
      idempotencyKey: checkoutKey(),
      quoteFingerprint: useQuote.fingerprint,
      contact: { email, phone },
      address: saved ? { savedAddressId: saved.id } : { ...addr, line2: addr.line2 || undefined, landmark: addr.landmark || undefined },
      saveAddress: !saved && saveAddress,
    };
    try {
      const res = await fetch('/api/checkout/create-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = (await res.json()) as CreateOrderResponse;
      if (data.ok) {
        try {
          sessionStorage.removeItem(KEY);
        } catch {
          /* ignore */
        }
        router.push(data.url);
        return; // keep the button disabled while the order page loads
      }
      if (data.code === 'PRICE_CHANGED' && data.quote) {
        setChanged({ before: useQuote, after: data.quote });
        setQuote(data.quote);
      } else {
        setError(data);
        if (data.fields) setFields(data.fields);
        if (data.code === 'CART_PROBLEM' || data.code === 'OUT_OF_STOCK') void cartStore.refresh();
        // The coupon came off the bag: show the new totals (the message above says why).
        if (data.code === 'COUPON') {
          void cartStore.refresh();
          if (/^[1-9]\d{5}$/.test(pincode)) void fetchQuote(pincode, state, true);
        }
      }
    } catch {
      setError({ ok: false, code: 'CONFLICT', error: 'Couldn’t reach the server. Your order was not placed; please try again.' });
    }
    inFlight.current = false;
    setPlacing(false);
  };

  const fieldError = (k: string) => fields[k] || null;
  const pinMessage = quoteError && (quoteError.code === 'UNSERVICEABLE' || quoteError.code === 'STATE_MISMATCH' || quoteError.code === 'INVALID') ? quoteError.error : null;
  const blockingQuote = quoteError && !pinMessage ? quoteError : null;
  const canPlace = !!quote && !quoting && !placing && !!email && !!phone && (!user || user.verified);

  if (cart && cart.lines.length === 0) {
    return (
      <div className={styles.warn}>
        <b>Your bag is empty.</b>
        <Link href="/shop" className="btn btn--solid" style={{ justifySelf: 'start' }}>
          Start shopping
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.layout}>
      <div className={styles.steps}>
        <section className={styles.step} aria-labelledby="s-contact">
          <h2 id="s-contact" className={styles.stepHead}>
            <span className={styles.num}>1</span> Contact
          </h2>
          <div className={styles.grid2}>
            <div className={styles.field}>
              <label htmlFor="c-email">Email</label>
              <input
                id="c-email"
                className={styles.input}
                type="email"
                autoComplete="email"
                value={email}
                readOnly={!!user}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={!!fieldError('contact.email')}
                aria-describedby={fieldError('contact.email') ? 'c-email-err' : undefined}
                required
              />
              {fieldError('contact.email') && (
                <p id="c-email-err" className={styles.err}>
                  {fieldError('contact.email')}
                </p>
              )}
              {!user && (
                <p className={styles.hint}>
                  Checking out as a guest. <Link href="/login?callbackUrl=/checkout">Log in</Link> to use saved addresses.
                </p>
              )}
            </div>
            <div className={styles.field}>
              <label htmlFor="c-phone">Mobile number</label>
              <input
                id="c-phone"
                className={styles.input}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="10-digit mobile"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                aria-invalid={!!fieldError('contact.phone')}
                aria-describedby={fieldError('contact.phone') ? 'c-phone-err' : undefined}
                required
              />
              {fieldError('contact.phone') && (
                <p id="c-phone-err" className={styles.err}>
                  {fieldError('contact.phone')}
                </p>
              )}
            </div>
          </div>
        </section>

        <section className={styles.step} aria-labelledby="s-address">
          <h2 id="s-address" className={styles.stepHead}>
            <span className={styles.num}>2</span> Delivery address
          </h2>
          {savedAddresses.length > 0 && (
            <div className={styles.savedList} role="radiogroup" aria-label="Saved addresses">
              {savedAddresses.map((a) => (
                <label key={a.id} className={styles.saved}>
                  <input type="radio" name="address" checked={addressMode === a.id} onChange={() => setAddressMode(a.id)} />
                  <span>
                    <b>{a.fullName}</b> · {a.phone}
                    <br />
                    {[a.line1, a.line2, a.landmark].filter(Boolean).join(', ')}
                    <br />
                    {a.city}, {a.state} {a.pincode}
                  </span>
                </label>
              ))}
              <label className={styles.saved}>
                <input type="radio" name="address" checked={addressMode === 'new'} onChange={() => setAddressMode('new')} />
                <span>Use a new address</span>
              </label>
            </div>
          )}

          {!saved && (
            <div className={styles.grid2}>
              <Field id="a-name" label="Full name" value={addr.fullName} onChange={set('fullName')} error={fieldError('address.fullName')} autoComplete="shipping name" />
              <Field id="a-phone" label="Phone" value={addr.phone} onChange={set('phone')} error={fieldError('address.phone')} autoComplete="shipping tel" type="tel" />
              <Field id="a-line1" label="House no., building, street" value={addr.line1} onChange={set('line1')} error={fieldError('address.line1')} autoComplete="shipping address-line1" full />
              <Field id="a-line2" label="Area, locality (optional)" value={addr.line2} onChange={set('line2')} error={fieldError('address.line2')} autoComplete="shipping address-line2" required={false} />
              <Field id="a-landmark" label="Landmark (optional)" value={addr.landmark} onChange={set('landmark')} error={fieldError('address.landmark')} required={false} />
              <Field id="a-city" label="City" value={addr.city} onChange={set('city')} error={fieldError('address.city')} autoComplete="shipping address-level2" />
              <div className={styles.field}>
                <label htmlFor="a-state">State</label>
                <select id="a-state" className={styles.select} value={addr.state} onChange={set('state')} aria-invalid={!!fieldError('address.state') || quoteError?.code === 'STATE_MISMATCH'} required autoComplete="shipping address-level1">
                  <option value="">Choose…</option>
                  {states.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                {(fieldError('address.state') || quoteError?.code === 'STATE_MISMATCH') && <p className={styles.err}>{fieldError('address.state') || quoteError?.error}</p>}
              </div>
              <div className={styles.field}>
                <label htmlFor="a-pin">Pincode</label>
                <input
                  id="a-pin"
                  className={styles.input}
                  inputMode="numeric"
                  autoComplete="shipping postal-code"
                  maxLength={6}
                  value={addr.pincode}
                  onChange={set('pincode')}
                  aria-invalid={!!fieldError('address.pincode') || quoteError?.code === 'UNSERVICEABLE'}
                  aria-describedby="pin-status"
                  required
                />
                <div id="pin-status" aria-live="polite">
                  {quoting && /^[1-9]\d{5}$/.test(addr.pincode) && <p className={styles.hint}>Checking…</p>}
                  {!quoting && quote && <p className={styles.ok}>Delivers to {quote.delivery.city}, {quote.delivery.state}.</p>}
                  {!quoting && quoteError?.code === 'UNSERVICEABLE' && <p className={styles.err}>{quoteError.error}</p>}
                  {fieldError('address.pincode') && <p className={styles.err}>{fieldError('address.pincode')}</p>}
                </div>
              </div>
            </div>
          )}
          {saved && quoteError?.code === 'UNSERVICEABLE' && <p className={styles.err}>{quoteError.error}</p>}
          {user && !saved && (
            <label className={styles.check}>
              <input type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} />
              Save this address to my account
            </label>
          )}
        </section>

        <section className={styles.step} aria-labelledby="s-review">
          <h2 id="s-review" className={styles.stepHead}>
            <span className={styles.num}>3</span> Review
          </h2>
          {quote ? (
            <p className={styles.hint}>
              Estimated delivery {quote.delivery.from} – {quote.delivery.to}. You’ll pay {formatINR(quote.grandTotal)} in the next step; the stock is held for you while you pay.
            </p>
          ) : (
            <p className={styles.hint}>{pinMessage ?? 'Enter your delivery pincode to see shipping, taxes and the total.'}</p>
          )}
        </section>
      </div>

      <aside className={styles.aside} aria-labelledby="s-summary">
        <h2 id="s-summary" className={styles.asideTitle}>
          Order summary
        </h2>
        <ul className={styles.items}>
          {(quote?.lines ?? cart?.lines.map((l) => ({ variantId: l.variantId, productName: l.productName, size: l.size, color: l.color, image: l.image?.url ?? null, quantity: l.quantity, lineTotal: l.lineTotal })) ?? []).map((l) => (
            <li key={l.variantId} className={styles.item}>
              {l.image ? <img src={thumb(l.image)!} alt="" width={52} height={65} /> : <span className={styles.itemThumb} />}
              <span>
                <span className={styles.itemName}>{l.productName}</span>
                <br />
                <span className={styles.itemMeta}>
                  {l.size} · {l.color} · Qty {l.quantity}
                </span>
              </span>
              <span>{formatINR(l.lineTotal)}</span>
            </li>
          ))}
        </ul>

        {quote ? (
          <div className={styles.rows}>
            <div className={styles.row}>
              <span>Subtotal</span>
              <span>{formatINR(quote.subtotal)}</span>
            </div>
            {quote.coupon ? (
              <div className={styles.row}>
                <span>Coupon {quote.coupon.code}</span>
                <span>− {formatINR(quote.discount)}</span>
              </div>
            ) : (
              <p className={styles.sub} style={{ margin: 0, fontSize: 13 }}>
                Have a coupon? <a href="/cart" style={{ textDecoration: 'underline' }}>Add it in your bag</a>.
              </p>
            )}
            {quote.couponNotice && (
              <p className={styles.err} role="status" style={{ margin: 0 }}>
                {quote.couponNotice}
              </p>
            )}
            {quote.coupon?.note && <p className={styles.sub} style={{ margin: 0, fontSize: 13 }}>{quote.coupon.note}</p>}
            <div className={styles.row}>
              <span>Shipping</span>
              <span>{quote.shipping === 0 ? 'Free' : formatINR(quote.shipping)}</span>
            </div>
            <div className={styles.row}>
              <span>GST {quote.pricesIncludeGst ? '(included)' : ''}</span>
              <span>{formatINR(quote.taxTotal)}</span>
            </div>
            {quote.intraState ? (
              <>
                <div className={`${styles.row} ${styles.sub}`}>
                  <span>CGST</span>
                  <span>{formatINR(quote.cgst)}</span>
                </div>
                <div className={`${styles.row} ${styles.sub}`}>
                  <span>SGST</span>
                  <span>{formatINR(quote.sgst)}</span>
                </div>
              </>
            ) : (
              <div className={`${styles.row} ${styles.sub}`}>
                <span>IGST</span>
                <span>{formatINR(quote.igst)}</span>
              </div>
            )}
            <div className={styles.total}>
              <span>Total</span>
              <span>{formatINR(quote.grandTotal)}</span>
            </div>
          </div>
        ) : (
          cart && (
            <div className={styles.rows}>
              <div className={styles.row}>
                <span>Subtotal</span>
                <span>{formatINR(cart.subtotal)}</span>
              </div>
              <p className={styles.hint}>Shipping and GST appear once you enter your pincode.</p>
            </div>
          )
        )}

        {changed && (
          <div className={styles.warn} role="alert">
            <b>Your total changed</b>
            <ul>
              {changed.after.lines.map((l) => {
                const was = changed.before.lines.find((b) => b.variantId === l.variantId);
                if (!was) return <li key={l.variantId}>{l.productName} was added.</li>;
                if (was.unitPrice !== l.unitPrice) return <li key={l.variantId}>{l.productName}: {formatINR(was.unitPrice)} → {formatINR(l.unitPrice)} each</li>;
                if (was.quantity !== l.quantity) return <li key={l.variantId}>{l.productName}: quantity {was.quantity} → {l.quantity}</li>;
                return null;
              })}
              {changed.before.lines.filter((b) => !changed.after.lines.some((l) => l.variantId === b.variantId)).map((b) => (
                <li key={b.variantId}>{b.productName} was removed.</li>
              ))}
              {changed.before.shipping !== changed.after.shipping && (
                <li>
                  Shipping: {formatINR(changed.before.shipping)} → {formatINR(changed.after.shipping)}
                </li>
              )}
              <li>
                Total: {formatINR(changed.before.grandTotal)} → <b>{formatINR(changed.after.grandTotal)}</b>
              </li>
            </ul>
            <div className={styles.actions}>
              <button
                type="button"
                className={`btn btn--solid ${styles.small}`}
                disabled={placing}
                onClick={() => {
                  const q = changed.after;
                  setChanged(null);
                  void place(q);
                }}
              >
                Confirm and place order
              </button>
              <button type="button" className={`btn ${styles.small}`} onClick={() => setChanged(null)}>
                OK
              </button>
            </div>
          </div>
        )}

        {(error || blockingQuote) && (
          <div className={styles.alert} role="alert">
            <span>{(error ?? blockingQuote)!.error}</span>
            {['CART_PROBLEM', 'OUT_OF_STOCK', 'EMPTY'].includes((error ?? blockingQuote)!.code) && (
              <Link href="/cart" className={`btn ${styles.small}`} style={{ justifySelf: 'start' }}>
                Review my bag
              </Link>
            )}
            {(error ?? blockingQuote)!.code === 'VERIFY_EMAIL' && (
              <Link href="/verify-email" className={`btn ${styles.small}`} style={{ justifySelf: 'start' }}>
                Verify my email
              </Link>
            )}
          </div>
        )}

        <button type="button" className={`btn btn--solid ${styles.place}`} disabled={!canPlace} onClick={() => void place()} aria-busy={placing}>
          {placing ? 'Placing order…' : quote ? `Place order · ${formatINR(quote.grandTotal)}` : 'Place order'}
        </button>
        <p className={styles.hint}>
          {quote?.pricesIncludeGst ?? true ? 'Prices include GST. ' : ''}Payment is the next step; nothing is charged yet.
        </p>
      </aside>
    </div>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  error,
  full = false,
  required = true,
  autoComplete,
  type = 'text',
}: {
  id: string;
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  error: string | null;
  full?: boolean;
  required?: boolean;
  autoComplete?: string;
  type?: string;
}) {
  return (
    <div className={`${styles.field} ${full ? styles.full : ''}`}>
      <label htmlFor={id}>{label}</label>
      <input id={id} className={styles.input} type={type} value={value} onChange={onChange} aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} required={required} autoComplete={autoComplete} />
      {error && (
        <p id={`${id}-err`} className={styles.err}>
          {error}
        </p>
      )}
    </div>
  );
}
