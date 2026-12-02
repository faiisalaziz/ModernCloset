'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { formatINR } from '@/lib/money';
import type { PincodeResult } from '@/lib/shipping/delivery';
import styles from './product.module.css';

const STORAGE_KEY = 'mc:pincode';
const VALID = /^[1-9]\d{5}$/;

function readSaved(): string {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY) ?? '';
    return VALID.test(v) ? v : '';
  } catch {
    return ''; // private mode or blocked storage
  }
}

/** "Check delivery" box. Remembers the last pincode on this device. */
export function PincodeCheck() {
  const [code, setCode] = useState('');
  const [result, setResult] = useState<PincodeResult | null>(null);
  const [busy, setBusy] = useState(false);

  const check = async (pin: string) => {
    if (!VALID.test(pin)) {
      setResult({ ok: false, error: 'Enter a valid 6-digit pincode.' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/shipping/pincode?code=${pin}`);
      const data = (await res.json()) as PincodeResult;
      setResult(data);
      if (data.ok) {
        try {
          window.localStorage.setItem(STORAGE_KEY, pin);
        } catch {
          /* storage unavailable: nothing to remember */
        }
      }
    } catch {
      setResult({ ok: false, error: 'Couldn’t check right now. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  // Check the remembered pincode once on load.
  useEffect(() => {
    const saved = readSaved();
    if (!saved) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring from localStorage after mount
    setCode(saved);
    void check(saved);
  }, []);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void check(code.trim());
  };

  return (
    <form className={styles.box} onSubmit={onSubmit} aria-labelledby="pin-title" noValidate>
      <p id="pin-title" className={styles.boxTitle}>
        Check delivery
      </p>
      <div className={styles.inline}>
        <input
          className={styles.input}
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={6}
          placeholder="Enter pincode"
          aria-label="Pincode"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        />
        <button type="submit" className={`btn ${styles.small}`} disabled={busy}>
          {busy ? 'Checking…' : 'Check'}
        </button>
      </div>
      <div aria-live="polite">
        {result && !result.ok && <p className={styles.bad}>{result.error}</p>}
        {result?.ok && !result.serviceable && (
          <p className={styles.bad}>
            <b>Not serviceable.</b> We don’t deliver to {result.pincode} yet.
          </p>
        )}
        {result?.ok && result.serviceable && (
          <>
            <p className={styles.ok}>
              <b>Delivery available</b> to {result.city}, {result.state}. Estimated {result.from} – {result.to}.
            </p>
            <p className={styles.hint}>
              {result.shippingFee === 0
                ? 'Free shipping.'
                : `Shipping ${formatINR(result.shippingFee ?? 0)}${result.freeAbove !== null ? `, free on orders over ${formatINR(result.freeAbove)}` : ''}.`}
            </p>
          </>
        )}
      </div>
    </form>
  );
}
