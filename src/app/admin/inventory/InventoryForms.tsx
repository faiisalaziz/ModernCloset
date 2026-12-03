'use client';

import { useActionState, useEffect, useId, useRef, useState } from 'react';
import { Button, SelectField, TextField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import ui from '@/components/admin/ui.module.css';
import { adjustStockAction, setCostAction, type InvState } from './actions';
import styles from './inventory.module.css';

const REASONS = [
  { value: 'RESTOCK', label: 'Restock (adds)' },
  { value: 'DAMAGED', label: 'Damaged (removes)' },
  { value: 'CORRECTION', label: 'Correction' },
  { value: 'TRANSFER', label: 'Store transfer' },
];

/** "Adjust" button + dialog: add or remove units with a required reason. */
export function AdjustStock({ variantId, label, stock, reserved }: { variantId: string; label: string; stock: number; reserved: number }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const toast = useToast();
  const [state, action, pending] = useActionState<InvState, FormData>(adjustStockAction, {});
  const [direction, setDirection] = useState<'add' | 'remove'>('add');
  const [reason, setReason] = useState('RESTOCK');
  const [qty, setQty] = useState('');

  useEffect(() => {
    if (!state.at || !state.message) return;
    if (state.ok) {
      toast.show(state.message);
      ref.current?.close();
    }
  }, [state, toast]);

  const open = () => {
    setDirection('add');
    setReason('RESTOCK');
    setQty('');
    ref.current?.showModal();
  };
  const n = Number(qty);
  const valid = Number.isInteger(n) && n > 0;
  const next = valid ? stock + (direction === 'add' ? n : -n) : null;
  const err = state.ok === false ? state : null;

  return (
    <>
      <button type="button" className={`${ui.button} ${ui.secondary} ${styles.small}`} onClick={open}>
        Adjust
      </button>
      <dialog ref={ref} className={ui.dialog} aria-labelledby={titleId}>
        <form action={action} key={state.ok ? state.at : 'draft'}>
          <div className={ui.dialogBody}>
            <h2 id={titleId}>Adjust stock</h2>
            <p className={ui.dialogText}>
              {label} · now <b>{stock}</b> in stock{reserved ? `, ${reserved} held for unpaid orders` : ''}.
            </p>
            <input type="hidden" name="variantId" value={variantId} />
            <div className={styles.formGrid}>
              <fieldset className={styles.toggle}>
                <legend>Change</legend>
                {(['add', 'remove'] as const).map((d) => (
                  <label key={d}>
                    <input
                      type="radio"
                      name="direction"
                      value={d}
                      checked={direction === d}
                      onChange={() => {
                        setDirection(d);
                        if (d === 'add' && reason === 'DAMAGED') setReason('RESTOCK');
                        if (d === 'remove' && reason === 'RESTOCK') setReason('DAMAGED');
                      }}
                    />
                    {d === 'add' ? 'Add units' : 'Remove units'}
                  </label>
                ))}
              </fieldset>
              <TextField name="quantity" label="Units" inputMode="numeric" required value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} error={err?.field === 'quantity' ? err.message : undefined} autoFocus />
              <SelectField
                name="reason"
                label="Reason"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                options={REASONS.filter((r) => (direction === 'add' ? r.value !== 'DAMAGED' : r.value !== 'RESTOCK'))}
                error={err?.field === 'reason' ? err.message : undefined}
              />
              <TextField name="note" label="Note (optional)" maxLength={300} placeholder="e.g. Supplier invoice 1182" />
            </div>
            {next !== null && (
              <p className={styles.preview}>
                Stock {stock} → <b>{next}</b>
                {next < reserved && <span className={ui.error}> (can’t go below the {reserved} held)</span>}
              </p>
            )}
            {err && !err.field && (
              <p className={ui.error} role="alert">
                {err.message}
              </p>
            )}
          </div>
          <div className={ui.dialogActions}>
            <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => ref.current?.close()} disabled={pending}>
              Cancel
            </button>
            <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={pending || !valid}>
              {pending ? 'Saving…' : 'Save change'}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

/** Cost price per piece (for stock valuation). Empty = not tracked. */
export function CostForm({ variantId, cost }: { variantId: string; cost: string }) {
  const toast = useToast();
  const [state, action, pending] = useActionState<InvState, FormData>(setCostAction, {});
  useEffect(() => {
    if (state.at && state.message) toast.show(state.message, state.ok ? 'success' : 'error');
  }, [state, toast]);
  return (
    <form action={action} className={styles.costForm}>
      <input type="hidden" name="variantId" value={variantId} />
      <TextField name="cost" label="Cost price ₹ per piece" inputMode="decimal" defaultValue={cost} placeholder="Not set" hint="What one piece cost you, for stock valuation. Never shown to customers." />
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? 'Saving…' : 'Save cost'}
      </Button>
    </form>
  );
}
