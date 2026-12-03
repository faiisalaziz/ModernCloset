'use client';

import { useActionState, useEffect } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button, CheckboxField, SelectField, TextareaField, TextField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import styles from '../coupons/coupons.module.css';
import { deleteStoreAction, saveStoreAction, type StoreState } from './actions';

export type StoreValues = { name?: string; line1?: string; line2?: string; city?: string; state?: string; pincode?: string; phone?: string; hours?: string; mapUrl?: string; isActive?: boolean; sortOrder?: string };

export function StoreForm({ id, values, states }: { id?: string; values: StoreValues; states: string[] }) {
  const toast = useToast();
  const [state, action, pending] = useActionState<StoreState, FormData>(saveStoreAction, {});
  useEffect(() => {
    if (state.at && state.message) toast.show(state.message, state.ok ? 'success' : 'error');
  }, [state, toast]);
  const e = state.ok === false ? (state.errors ?? {}) : {};

  return (
    <form action={action} className={styles.form} style={{ maxWidth: 'none', gap: 12 }} key={state.ok ? state.at : 'edit'}>
      {id && <input type="hidden" name="id" value={id} />}
      <div className={styles.grid}>
        <TextField name="name" label="Store name" required maxLength={80} defaultValue={values.name} error={e.name} placeholder="Modern Closet, Indiranagar" />
        <TextField name="phone" label="Phone" type="tel" maxLength={20} defaultValue={values.phone} error={e.phone} />
        <TextField name="line1" label="Address" required maxLength={160} defaultValue={values.line1} error={e.line1} />
        <TextField name="line2" label="Address line 2" maxLength={160} defaultValue={values.line2} error={e.line2} />
        <TextField name="city" label="City" required maxLength={60} defaultValue={values.city} error={e.city} />
        <SelectField name="state" label="State" required placeholder="Choose a state" defaultValue={values.state ?? ''} error={e.state} options={states.map((s) => ({ value: s, label: s }))} />
        <TextField name="pincode" label="Pincode" required inputMode="numeric" maxLength={6} defaultValue={values.pincode} error={e.pincode} />
        <TextField name="mapUrl" label="Map link (optional)" type="url" maxLength={500} defaultValue={values.mapUrl} error={e.mapUrl} hint="Google Maps → Share → Copy link. Empty = a map search for the address." />
      </div>
      <TextareaField name="hours" label="Opening hours" rows={3} maxLength={300} defaultValue={values.hours} error={e.hours} placeholder={'Mon–Sat: 11 am – 9 pm\nSun: 12 – 8 pm'} />
      <div className={styles.grid}>
        <TextField name="sortOrder" label="Order" inputMode="numeric" defaultValue={values.sortOrder ?? '0'} error={e.sortOrder} hint="Lower shows first." />
      </div>
      <CheckboxField name="isActive" label="Show on the Stores page" defaultChecked={values.isActive !== false} />
      <div className={styles.actions}>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : id ? 'Save' : 'Add store'}
        </Button>
        {id && (
          <ConfirmDialog
            title="Delete this store?"
            description="It disappears from the Stores page at once. To hide it for a while, untick “Show on the Stores page” instead."
            confirmLabel="Delete"
            tone="danger"
            onConfirm={async () => {
              const r = await deleteStoreAction(id);
              if (!r.ok) throw new Error(r.message);
              toast.show(r.message);
            }}
            trigger={(open) => (
              <Button type="button" variant="danger" onClick={open}>
                Delete
              </Button>
            )}
          />
        )}
      </div>
    </form>
  );
}
