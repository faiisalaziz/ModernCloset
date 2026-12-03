'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useRef, useState } from 'react';
import { Button, CheckboxField, SelectField, TextareaField, TextField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { useUnsavedChanges } from '@/components/admin/useUnsavedChanges';
import type { SettingsFormValues } from '@/server/settings-form';
import styles from '../manage.module.css';
import { saveSettingsAction, type SettingsState } from './actions';

export function SettingsForm({ initial, states }: { initial: SettingsFormValues; states: string[] }) {
  const toast = useToast();
  const router = useRouter();
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveSettingsAction, {});
  const [values, setValues] = useState(initial);
  const formRef = useRef<HTMLFormElement>(null);

  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  useUnsavedChanges(dirty && !pending);

  useEffect(() => {
    if (!state.message) return;
    toast.show(state.message, state.ok ? 'success' : 'error');
    if (state.ok) router.refresh();
  }, [state, toast, router]);

  const errors = state.ok ? {} : (state.errors ?? {});
  const set = <K extends keyof SettingsFormValues>(k: K) => (v: SettingsFormValues[K]) => setValues((s) => ({ ...s, [k]: v }));
  const text = (k: Exclude<keyof SettingsFormValues, 'pricesIncludeGst' | 'shippingTaxable' | 'refundShipping'>) => ({
    name: k,
    value: values[k],
    error: errors[k],
    onChange: (e: { target: { value: string } }) => set(k)(e.target.value),
  });

  return (
    <form ref={formRef} action={action} noValidate className={styles.stack}>
      <section className={styles.panel} aria-labelledby="s-business">
        <h2 id="s-business">Business details</h2>
        <p className={styles.hint}>Printed on invoices.</p>
        <div className={styles.grid2}>
          <TextField label="Business name" required maxLength={100} {...text('businessName')} />
          <TextField
            label="GSTIN"
            maxLength={15}
            placeholder="27ABCDE1234F1Z5"
            autoCapitalize="characters"
            hint="15 characters. Checked for typos and against the state below. Leave empty until registered."
            {...text('gstin')}
            onChange={(e) => set('gstin')(e.target.value.toUpperCase().replace(/\s/g, ''))}
          />
          <SelectField label="State" placeholder="Choose a state" options={states.map((s) => ({ value: s, label: s }))} {...text('state')} hint="Decides CGST + SGST (same state) or IGST (other states)." />
        </div>
        <TextareaField label="Registered address" rows={3} maxLength={300} {...text('address')} />
      </section>

      <section className={styles.panel} aria-labelledby="s-tax">
        <h2 id="s-tax">Tax</h2>
        <p className={styles.hint}>Apparel GST depends on the price of each piece after discount. Confirm current rates with your CA.</p>
        <div className={styles.grid2}>
          <TextField label="Pieces priced up to ₹" inputMode="decimal" required {...text('slabThreshold')} />
          <TextField label="…are taxed at GST %" inputMode="decimal" required {...text('slabLowPercent')} />
          <TextField label="Above that, GST %" inputMode="decimal" required {...text('slabHighPercent')} />
          <TextField label="Default GST %" inputMode="decimal" required hint="Used only when the slabs can’t be applied." {...text('defaultGstPercent')} />
        </div>
        <CheckboxField
          name="pricesIncludeGst"
          label="Prices include GST (the price on the tag is what the customer pays)"
          checked={values.pricesIncludeGst}
          onChange={(e) => set('pricesIncludeGst')(e.target.checked)}
        />
        <CheckboxField
          name="shippingTaxable"
          label="Charge GST on shipping (at the highest rate among the order’s items). Ask your CA."
          checked={values.shippingTaxable}
          onChange={(e) => set('shippingTaxable')(e.target.checked)}
        />
      </section>

      <section className={styles.panel} aria-labelledby="s-shipping">
        <h2 id="s-shipping">Shipping</h2>
        <div className={styles.grid2}>
          <TextField label="Flat shipping fee ₹" inputMode="decimal" required hint="Charged unless a pincode has its own charge." {...text('flatFee')} />
          <TextField label="Free shipping from ₹" inputMode="decimal" placeholder="Never free" hint="Order subtotal at which shipping is free. Leave empty for never." {...text('freeAbove')} />
        </div>
      </section>

      <section className={styles.panel} aria-labelledby="s-orders">
        <h2 id="s-orders">Orders</h2>
        <div className={styles.grid2}>
          <TextField label="Unpaid orders expire after (minutes)" inputMode="numeric" required hint="Reserved stock is released then. 5 to 1440." {...text('expiryMinutes')} />
          <TextField label="Low stock alert at (units available)" inputMode="numeric" required hint="Variants with this many or fewer available show as low stock. Default 5." {...text('lowStockThreshold')} />
          <TextField label="Store alert emails" placeholder="Every admin" hint="New orders, low stock and payment problems go here. Separate several with commas. Empty = every admin account." {...text('alertEmails')} />
        </div>
      </section>

      <section className={styles.panel} aria-labelledby="s-returns">
        <h2 id="s-returns">Returns and exchanges</h2>
        <div className={styles.grid2}>
          <TextField label="Return window (days after delivery)" inputMode="numeric" required hint="Customers can ask until the end of this day (India time). 0 turns returns off." {...text('returnWindowDays')} />
          <TextareaField label="Reasons customers can choose" rows={4} required hint="One per line." {...text('returnReasons')} />
        </div>
        <CheckboxField
          name="refundShipping"
          label="Refund the shipping charge too, when every item of an order is returned"
          checked={values.refundShipping}
          onChange={(e) => set('refundShipping')(e.target.checked)}
        />
      </section>

      <section className={styles.panel} aria-labelledby="s-contact">
        <h2 id="s-contact">Contact and legal</h2>
        <p className={styles.hint}>Shown on the Contact page, the footer and the policies. Empty fields are left out.</p>
        <div className={styles.grid2}>
          <TextField label="Customer care email" type="email" maxLength={254} {...text('contactEmail')} />
          <TextField label="Customer care phone" type="tel" maxLength={20} placeholder="+91 98765 43210" {...text('contactPhone')} />
          <TextField label="Support hours" maxLength={80} placeholder="Mon–Sat, 10 am – 6 pm" {...text('contactHours')} />
          <TextField label="Instagram handle" maxLength={60} placeholder="modern.closet" {...text('instagram')} />
          <TextField label="Grievance officer name" maxLength={80} hint="Required for Indian online stores (E-Commerce Rules, 2020)." {...text('grievanceName')} />
          <TextField label="Grievance officer email" type="email" maxLength={254} {...text('grievanceEmail')} />
        </div>
      </section>

      <section className={styles.panel} aria-labelledby="s-invoice">
        <h2 id="s-invoice">Invoice</h2>
        <div className={styles.grid2}>
          <TextField
            label="Invoice number prefix"
            maxLength={10}
            required
            hint={`Invoice numbers will start with ${values.invoicePrefix || 'MC'}. 1–10 capital letters or numbers.`}
            {...text('invoicePrefix')}
            onChange={(e) => set('invoicePrefix')(e.target.value.toUpperCase())}
          />
        </div>
      </section>

      <div className={styles.sticky}>
        <span className={dirty ? styles.dirty : styles.muted}>{dirty ? 'You have unsaved changes' : 'All changes saved'}</span>
        <div className={styles.row}>
          {dirty && (
            <Button type="button" variant="secondary" onClick={() => setValues(initial)} disabled={pending}>
              Discard changes
            </Button>
          )}
          <Button type="submit" disabled={pending || !dirty}>
            {pending ? 'Saving…' : 'Save settings'}
          </Button>
        </div>
      </div>
    </form>
  );
}
