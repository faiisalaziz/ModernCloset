'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { cartStore } from '@/lib/cart/store';
import { formatINR } from '@/lib/money';
import styles from './checkout.module.css';

// Razorpay Checkout (UPI, cards, netbanking, wallets: Razorpay shows the methods). The browser
// only reports what Razorpay told it; our server verifies the signature AND asks Razorpay before
// the order is marked paid.

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayFailure = { error?: { description?: string; reason?: string } };
type RazorpayInstance = { open(): void; on(event: 'payment.failed', cb: (r: RazorpayFailure) => void): void };
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';
let loading: Promise<boolean> | null = null;
function loadCheckout(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  loading ??= new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve(true);
    s.onerror = () => {
      loading = null;
      resolve(false);
    };
    document.body.appendChild(s);
  });
  return loading;
}

type State =
  | { s: 'idle' }
  | { s: 'starting' }
  | { s: 'open' }
  | { s: 'verifying' }
  | { s: 'paid' }
  | { s: 'waiting'; message: string } // the bank/webhook will confirm shortly
  | { s: 'failed'; message: string }
  | { s: 'cancelled' }
  | { s: 'error'; message: string };

type Props = {
  orderNumber: string;
  token: string | null;
  amount: number;
  expiresAtLabel: string;
  /** Shown when a previous attempt failed (recorded from Razorpay's webhook). */
  lastFailure: string | null;
};

export function PayButton({ orderNumber, token, amount, expiresAtLabel, lastFailure }: Props) {
  const router = useRouter();
  const [state, setState] = useState<State>(lastFailure ? { s: 'failed', message: lastFailure } : { s: 'idle' });
  const busy = useRef(false);

  // While waiting for confirmation, refresh the page every few seconds (the webhook may finish it).
  useEffect(() => {
    if (state.s !== 'waiting') return;
    let n = 0;
    const t = setInterval(() => {
      n++;
      router.refresh();
      if (n >= 20) clearInterval(t);
    }, 3000);
    return () => clearInterval(t);
  }, [state.s, router]);

  const pay = async () => {
    if (busy.current) return;
    busy.current = true;
    setState({ s: 'starting' });
    try {
      const [res, loaded] = await Promise.all([
        fetch('/api/payments/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(token ? { orderNumber, token } : { orderNumber }) }),
        loadCheckout(),
      ]);
      const data = (await res.json()) as
        | { ok: true; keyId: string; razorpayOrderId: string; amount: number; currency: string; prefill: Record<string, string>; timeout: number }
        | { ok: false; error: string; code?: string };
      if (!data.ok) {
        busy.current = false;
        if (data.code === 'NOT_PAYABLE' || data.code === 'EXPIRED') router.refresh();
        return setState({ s: 'error', message: data.error });
      }
      if (!loaded || !window.Razorpay) {
        busy.current = false;
        return setState({ s: 'error', message: 'Couldn’t load the payment window. Check your connection or disable blockers for checkout.razorpay.com, then try again.' });
      }

      const rzp = new window.Razorpay({
        key: data.keyId,
        order_id: data.razorpayOrderId,
        amount: data.amount,
        currency: data.currency,
        name: 'Modern Closet',
        description: `Order ${orderNumber}`,
        prefill: data.prefill,
        timeout: data.timeout,
        theme: { color: '#1d1d1b' },
        modal: {
          ondismiss: () => {
            busy.current = false;
            setState((st) => (st.s === 'open' ? { s: 'cancelled' } : st));
          },
        },
        handler: async (r: RazorpayResponse) => {
          setState({ s: 'verifying' });
          const v = await fetch('/api/payments/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ razorpay_order_id: r.razorpay_order_id, razorpay_payment_id: r.razorpay_payment_id, razorpay_signature: r.razorpay_signature }),
          }).catch(() => null);
          const out = (await v?.json().catch(() => null)) as { ok: boolean; code?: string; error?: string } | null;
          busy.current = false;
          if (out?.ok) {
            setState({ s: 'paid' });
            void cartStore.refresh();
            router.refresh();
          } else if (out?.code === 'FAILED') {
            setState({ s: 'failed', message: out.error ?? 'The payment failed.' });
          } else {
            // Signature fine but still processing, or our server couldn't reach Razorpay: the webhook will settle it.
            setState({ s: 'waiting', message: out?.error ?? 'We’re confirming your payment. This page will update shortly.' });
          }
        },
      });
      rzp.on('payment.failed', (r) => {
        // Razorpay keeps its window open so the customer can try another method; we just note it.
        setState({ s: 'failed', message: r.error?.description ?? 'The payment failed.' });
      });
      setState({ s: 'open' });
      rzp.open();
    } catch {
      busy.current = false;
      setState({ s: 'error', message: 'Couldn’t start the payment. Please check your connection and try again.' });
    }
  };

  const working = state.s === 'starting' || state.s === 'open' || state.s === 'verifying';
  const retry = state.s === 'failed' || state.s === 'cancelled' || state.s === 'error';

  return (
    <div className={styles.pay} aria-live="polite">
      {state.s === 'failed' && (
        <p className={styles.payBad} role="alert">
          <b>Payment failed:</b> {state.message} You can try again or use another method.
        </p>
      )}
      {state.s === 'cancelled' && <p className={styles.payNote}>Payment cancelled. Your items are held until {expiresAtLabel}.</p>}
      {state.s === 'error' && (
        <p className={styles.payBad} role="alert">
          {state.message}
        </p>
      )}
      {state.s === 'verifying' && <p className={styles.payNote}>Confirming your payment… please don’t close this page.</p>}
      {state.s === 'waiting' && <p className={styles.payNote}>{state.message}</p>}
      {state.s === 'paid' && <p className={styles.payOk}>Payment received. Thank you!</p>}

      {state.s !== 'paid' && state.s !== 'waiting' && (
        <button type="button" className={`btn btn--light ${styles.payButton}`} onClick={() => void pay()} disabled={working} aria-busy={working}>
          {state.s === 'starting' ? 'Opening secure payment…' : state.s === 'open' ? 'Payment window open…' : state.s === 'verifying' ? 'Confirming…' : retry ? `Retry payment · ${formatINR(amount)}` : `Pay ${formatINR(amount)}`}
        </button>
      )}
      <p className={styles.payNote}>UPI, cards, netbanking and wallets via Razorpay. Your card details never reach our servers.</p>
    </div>
  );
}
