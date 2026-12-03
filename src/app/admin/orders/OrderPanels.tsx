'use client';

import { useActionState, useEffect, useState } from 'react';
import { Button, CheckboxField, TextField, TextareaField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import type { OrderStatus } from '@/lib/orders/status';
import { addNoteAction, changeStatusAction, issueRefundAction, rejectRefundAction, updateTrackingAction, type OrderActionState } from './actions';
import styles from './orders.module.css';

type Transition = { to: OrderStatus; label: string; needsTracking?: boolean };

/** Toast for every finished action; returns the error to show inline. */
function useResult(state: OrderActionState) {
  const toast = useToast();
  useEffect(() => {
    if (!state.at || !state.message) return;
    toast.show(state.message, state.ok ? 'success' : 'error');
  }, [state, toast]);
  return state.ok === false ? state : null;
}

function Hidden({ orderNumber, extra }: { orderNumber: string; extra?: Record<string, string> }) {
  return (
    <>
      <input type="hidden" name="orderNumber" value={orderNumber} />
      {Object.entries(extra ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}

// ───────── Status ─────────

function TransitionForm({ orderNumber, from, t, paid, canRefund }: { orderNumber: string; from: OrderStatus; t: Transition; paid: boolean; canRefund: boolean }) {
  const [state, action, pending] = useActionState<OrderActionState, FormData>(changeStatusAction, {});
  const err = useResult(state);
  const danger = t.to === 'CANCELLED';
  const needsForm = t.needsTracking || danger || t.to === 'RETURNED' || t.to === 'RETURN_REQUESTED' || (from === 'RETURN_REQUESTED' && t.to === 'DELIVERED');

  if (!needsForm) {
    return (
      <form action={action}>
        <Hidden orderNumber={orderNumber} extra={{ from, to: t.to }} />
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : t.label}
        </Button>
        {err && <p className={styles.err}>{err.message}</p>}
      </form>
    );
  }

  return (
    <details open={!!err}>
      <summary className={`btn ${danger ? styles.dangerBtn : ''}`} style={{ listStyle: 'none', cursor: 'pointer', display: 'inline-flex' }}>
        {t.label}…
      </summary>
      <form action={action} className={styles.form} style={{ marginTop: 12 }} key={state.at}>
        <Hidden orderNumber={orderNumber} extra={{ from, to: t.to }} />
        {t.needsTracking && (
          <>
            <TextField name="courierName" label="Courier" required maxLength={60} placeholder="Delhivery" list="couriers" error={err?.field === 'courierName' ? err.message : undefined} />
            <datalist id="couriers">
              {['Delhivery', 'Blue Dart', 'DTDC', 'India Post', 'Ecom Express', 'Xpressbees', 'Shiprocket'].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <TextField name="trackingNumber" label="Tracking (AWB) number" required maxLength={40} pattern="[A-Za-z0-9\-]{4,40}" error={err?.field === 'trackingNumber' ? err.message : undefined} />
          </>
        )}
        <TextField name="note" label={danger ? 'Reason (customers see a generic message)' : 'Note (optional, staff only)'} maxLength={500} required={danger} />
        {t.to === 'RETURNED' && <CheckboxField name="restock" label="Put the items back in stock (untick for damaged returns)" defaultChecked />}
        {danger && paid && canRefund && <CheckboxField name="refundNow" label="Refund the full amount now" defaultChecked />}
        {danger && paid && !canRefund && <p className={styles.hint}>The items go back in stock and a refund request is opened for an admin to approve.</p>}
        {danger && !paid && <p className={styles.hint}>Not paid yet: the reserved stock is released. A payment that arrives later is refunded automatically.</p>}
        <div className={styles.actions}>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={pending}>
            {pending ? 'Saving…' : danger ? 'Cancel this order' : t.label}
          </Button>
        </div>
        {err && !err.field && <p className={styles.err}>{err.message}</p>}
      </form>
    </details>
  );
}

export function StatusPanel(props: { orderNumber: string; status: OrderStatus; transitions: Transition[]; paid: boolean; canRefund: boolean }) {
  if (!props.transitions.length) return <p className={styles.hint}>No status changes are available from here.</p>;
  return (
    <div className={styles.list}>
      {props.transitions.map((t) => (
        <TransitionForm key={t.to} orderNumber={props.orderNumber} from={props.status} t={t} paid={props.paid} canRefund={props.canRefund} />
      ))}
    </div>
  );
}

// ───────── Tracking fix ─────────

export function TrackingForm({ orderNumber, courierName, trackingNumber }: { orderNumber: string; courierName: string; trackingNumber: string }) {
  const [state, action, pending] = useActionState<OrderActionState, FormData>(updateTrackingAction, {});
  const err = useResult(state);
  return (
    <details>
      <summary style={{ cursor: 'pointer', fontSize: 14, textDecoration: 'underline' }}>Edit tracking</summary>
      <form action={action} className={styles.form} style={{ marginTop: 10 }}>
        <Hidden orderNumber={orderNumber} />
        <TextField name="courierName" label="Courier" required maxLength={60} defaultValue={courierName} error={err?.field === 'courierName' ? err.message : undefined} />
        <TextField name="trackingNumber" label="Tracking (AWB) number" required maxLength={40} defaultValue={trackingNumber} error={err?.field === 'trackingNumber' ? err.message : undefined} />
        <div className={styles.actions}>
          <Button type="submit" variant="secondary" disabled={pending}>
            {pending ? 'Saving…' : 'Save tracking'}
          </Button>
        </div>
      </form>
    </details>
  );
}

// ───────── Refunds (ADMIN) ─────────

function newKey() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

/** One key per mounted form: a double click sends the same key, so the money moves once. */
function IdempotencyKey() {
  const [key] = useState(newKey);
  return <input type="hidden" name="idempotencyKey" value={key} />;
}

export function RefundForm({ orderNumber, refundable, refundableText }: { orderNumber: string; refundable: string; refundableText: string }) {
  const [state, action, pending] = useActionState<OrderActionState, FormData>(issueRefundAction, {});
  const err = useResult(state);
  return (
    <details>
      <summary className="btn" style={{ listStyle: 'none', cursor: 'pointer', display: 'inline-flex' }}>
        Refund…
      </summary>
      {/* Re-mounted after each successful refund, which gives the next one a fresh key. */}
      <form action={action} className={styles.form} style={{ marginTop: 12 }} key={state.ok ? state.at : 'draft'}>
        <Hidden orderNumber={orderNumber} />
        <IdempotencyKey />
        <TextField name="amount" label="Amount ₹" inputMode="decimal" required defaultValue={refundable} hint={`Up to ${refundableText}. Partial refunds are fine.`} error={err?.field === 'amount' ? err.message : undefined} />
        <TextField name="reason" label="Reason" required minLength={3} maxLength={200} placeholder="Damaged item" error={err?.field === 'reason' ? err.message : undefined} />
        <div className={styles.actions}>
          <Button type="submit" variant="danger" disabled={pending}>
            {pending ? 'Refunding…' : 'Issue refund'}
          </Button>
        </div>
        {err && !['amount', 'reason'].includes(err.field ?? '') && <p className={styles.err}>{err.message}</p>}
      </form>
    </details>
  );
}

export function RefundRequestActions({ orderNumber, requestId, amount }: { orderNumber: string; requestId: string; amount: string }) {
  const [approveState, approve, approving] = useActionState<OrderActionState, FormData>(issueRefundAction, {});
  const [rejectState, reject, rejecting] = useActionState<OrderActionState, FormData>(rejectRefundAction, {});
  const approveErr = useResult(approveState);
  const rejectErr = useResult(rejectState);
  const [key] = useState(newKey);
  return (
    <div className={styles.form}>
      <form action={approve}>
        <Hidden orderNumber={orderNumber} extra={{ requestId, amount, idempotencyKey: key, reason: 'Refund request approved' }} />
        <Button type="submit" disabled={approving}>
          {approving ? 'Refunding…' : `Approve and refund ₹${amount}`}
        </Button>
        {approveErr && <p className={styles.err}>{approveErr.message}</p>}
      </form>
      <details>
        <summary style={{ cursor: 'pointer', fontSize: 14, textDecoration: 'underline' }}>Reject…</summary>
        <form action={reject} className={styles.form} style={{ marginTop: 8 }}>
          <Hidden orderNumber={orderNumber} extra={{ requestId }} />
          <TextField name="note" label="Why?" required minLength={3} maxLength={300} />
          <Button type="submit" variant="secondary" disabled={rejecting}>
            {rejecting ? 'Saving…' : 'Reject request'}
          </Button>
          {rejectErr && <p className={styles.err}>{rejectErr.message}</p>}
        </form>
      </details>
    </div>
  );
}

// ───────── Notes ─────────

export function NoteForm({ orderNumber }: { orderNumber: string }) {
  const [state, action, pending] = useActionState<OrderActionState, FormData>(addNoteAction, {});
  const err = useResult(state);
  return (
    <form action={action} className={styles.form} key={state.ok ? state.at : 'draft'}>
      <Hidden orderNumber={orderNumber} />
      <TextareaField name="body" label="Add a note (staff only)" rows={3} maxLength={2000} required error={err?.message} />
      <div className={styles.actions}>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? 'Saving…' : 'Add note'}
        </Button>
      </div>
    </form>
  );
}
