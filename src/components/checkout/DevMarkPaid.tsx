'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { cartStore } from '@/lib/cart/store';
import styles from './checkout.module.css';

/** DEVELOPMENT ONLY. Never rendered (and the API refuses) when NODE_ENV is production. */
export function DevMarkPaid({ orderNumber, token }: { orderNumber: string; token: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className={styles.dev}>
      <b>Developer tool (not shown in production)</b>
      <span>Simulates a successful payment so you can test what happens after it.</span>
      <button
        type="button"
        className={`btn ${styles.small}`}
        style={{ justifySelf: 'start' }}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await fetch(`/api/dev/orders/${orderNumber}/mark-paid`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(token ? { token } : {}) });
          const data = (await res.json().catch(() => ({ ok: false, error: 'Failed.' }))) as { ok: boolean; error?: string };
          setBusy(false);
          if (!data.ok) return setError(data.error ?? 'Failed.');
          void cartStore.refresh();
          router.refresh();
        }}
      >
        {busy ? 'Marking…' : 'Mark as paid (dev only)'}
      </button>
      {error && <p className={styles.err}>{error}</p>}
    </div>
  );
}
