'use client';

import { useActionState, useEffect, useState } from 'react';
import { Button, SelectField, TextField, TextareaField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import {
  approveReturnAction,
  closeReturnAction,
  receiveReturnAction,
  refundReturnAction,
  rejectReturnAction,
  switchToRefundAction,
  type ReturnActionState,
} from './actions';
import styles from '../orders/orders.module.css';

type Action = (prev: ReturnActionState, fd: FormData) => Promise<ReturnActionState>;

function useStep(action: Action) {
  const toast = useToast();
  const [state, run, pending] = useActionState<ReturnActionState, FormData>(action, {});
  useEffect(() => {
    if (state.at && state.message) toast.show(state.message, state.ok ? 'success' : 'error');
  }, [state, toast]);
  return { state, run, pending, err: state.ok === false ? state : null };
}

export function ApproveForm({ id, exchange }: { id: string; exchange: boolean }) {
  const { run, pending, err } = useStep(approveReturnAction);
  const [method, setMethod] = useState('CUSTOMER_SHIPS');
  return (
    <form action={run} className={styles.form}>
      <input type="hidden" name="id" value={id} />
      <SelectField
        name="method"
        label="How it comes back"
        value={method}
        onChange={(e) => setMethod(e.target.value)}
        options={[
          { value: 'CUSTOMER_SHIPS', label: 'Customer ships it to us' },
          { value: 'PICKUP', label: 'We arrange a pickup' },
        ]}
      />
      {method === 'PICKUP' && (
        <>
          <TextField name="courierName" label="Pickup courier (optional)" maxLength={60} error={err?.field === 'courierName' ? err.message : undefined} />
          <TextField name="trackingNumber" label="Pickup AWB (optional)" maxLength={40} error={err?.field === 'trackingNumber' ? err.message : undefined} />
        </>
      )}
      {exchange && <p className={styles.hint}>Approving reserves the new size so nobody else can buy it.</p>}
      <div className={styles.actions}>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Approve'}
        </Button>
      </div>
      {err && !err.field && <p className={styles.err}>{err.message}</p>}
    </form>
  );
}

export function RejectForm({ id }: { id: string }) {
  const { run, pending, err } = useStep(rejectReturnAction);
  return (
    <details>
      <summary style={{ cursor: 'pointer', fontSize: 14, textDecoration: 'underline' }}>Reject…</summary>
      <form action={run} className={styles.form} style={{ marginTop: 10 }}>
        <input type="hidden" name="id" value={id} />
        <TextareaField name="reason" label="Reason (sent to the customer)" rows={3} maxLength={500} required error={err?.message} />
        <div className={styles.actions}>
          <Button type="submit" variant="danger" disabled={pending}>
            {pending ? 'Saving…' : 'Reject request'}
          </Button>
        </div>
      </form>
    </details>
  );
}

export function SwitchToRefundForm({ id }: { id: string }) {
  const { run, pending } = useStep(switchToRefundAction);
  return (
    <form action={run}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? 'Saving…' : 'Switch to a refund'}
      </Button>
    </form>
  );
}

export function ReceiveForm({ id, items }: { id: string; items: { id: string; label: string }[] }) {
  const { run, pending, err } = useStep(receiveReturnAction);
  return (
    <form action={run} className={styles.form}>
      <input type="hidden" name="id" value={id} />
      {items.map((i) => (
        <fieldset key={i.id} className={styles.note} style={{ border: 0 }}>
          <input type="hidden" name="itemId" value={i.id} />
          <legend style={{ fontWeight: 600, fontSize: 14 }}>{i.label}</legend>
          <SelectField
            name={`outcome-${i.id}`}
            label="After inspection"
            defaultValue="RESTOCK"
            options={[
              { value: 'RESTOCK', label: 'Good: back into stock' },
              { value: 'WRITE_OFF', label: 'Damaged: write off' },
            ]}
          />
          <TextField name={`note-${i.id}`} label="Note (optional)" maxLength={300} />
        </fieldset>
      ))}
      <div className={styles.actions}>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Mark received'}
        </Button>
      </div>
      {err && <p className={styles.err}>{err.message}</p>}
    </form>
  );
}

export function RefundForm({ id, amountText, idempotencyKey }: { id: string; amountText: string; idempotencyKey: string }) {
  const { run, pending, err } = useStep(refundReturnAction);
  return (
    <form action={run} className={styles.form}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <p className={styles.hint}>Refunds {amountText} to the customer’s original payment method through Razorpay.</p>
      <div className={styles.actions}>
        <Button type="submit" variant="danger" disabled={pending}>
          {pending ? 'Refunding…' : `Refund ${amountText}`}
        </Button>
      </div>
      {err && <p className={styles.err}>{err.message}</p>}
    </form>
  );
}

export function CloseForm({ id }: { id: string }) {
  const { run, pending } = useStep(closeReturnAction);
  return (
    <form action={run}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? 'Saving…' : 'Close'}
      </Button>
    </form>
  );
}
