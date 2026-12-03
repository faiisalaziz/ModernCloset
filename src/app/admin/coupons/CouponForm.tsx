'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useActionState, useEffect, useMemo, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button, CheckboxField, SelectField, TextField, TextareaField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { useUnsavedChanges } from '@/components/admin/useUnsavedChanges';
import type { CouponFormValues } from '@/server/coupons/admin';
import { deleteCouponAction, saveCouponAction, type CouponFormState } from './actions';
import styles from './coupons.module.css';

type Option = { value: string; label: string };

export function CouponForm({
  id,
  updatedAt,
  initial,
  categories,
  products,
  usage,
}: {
  id?: string;
  updatedAt?: string;
  initial: CouponFormValues;
  categories: Option[];
  products: Option[];
  usage?: { used: number; reserved: number; orders: number };
}) {
  const toast = useToast();
  const router = useRouter();
  const search = useSearchParams();
  const [state, action, pending] = useActionState<CouponFormState, FormData>(saveCouponAction, {});
  const start = state.ok === false && state.values ? state.values : initial;
  const [v, setV] = useState(start);
  const [productFilter, setProductFilter] = useState('');
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  useUnsavedChanges(dirty && !pending);

  useEffect(() => {
    if (search.get('created')) {
      toast.show('Coupon created.');
      router.replace(`/admin/coupons/${id}`);
    }
  }, [search, toast, router, id]);
  useEffect(() => {
    if (!state.at || !state.message) return;
    toast.show(state.message, state.ok ? 'success' : 'error');
  }, [state, toast]);

  const errors = state.ok === false ? (state.errors ?? {}) : {};
  const set = <K extends keyof CouponFormValues>(k: K, value: CouponFormValues[K]) => setV((s) => ({ ...s, [k]: value }));
  const toggle = (k: 'categoryIds' | 'productIds', value: string) =>
    setV((s) => ({ ...s, [k]: s[k].includes(value) ? s[k].filter((x) => x !== value) : [...s[k], value] }));
  const shownProducts = useMemo(() => {
    const q = productFilter.trim().toLowerCase();
    return products.filter((p) => v.productIds.includes(p.value) || !q || p.label.toLowerCase().includes(q)).slice(0, 80);
  }, [products, productFilter, v.productIds]);

  const summary =
    v.type === 'PERCENT'
      ? `${v.value || '…'}% off${v.maxDiscount ? `, up to ₹${v.maxDiscount}` : ''}`
      : `₹${v.value || '…'} off`;
  const scope = v.categoryIds.length || v.productIds.length ? `${v.categoryIds.length} categor${v.categoryIds.length === 1 ? 'y' : 'ies'}, ${v.productIds.length} product${v.productIds.length === 1 ? '' : 's'}` : 'the whole catalogue';

  return (
    <form action={action} className={styles.form} key={state.ok ? state.at : 'edit'}>
      {id && <input type="hidden" name="id" value={id} />}
      {updatedAt && <input type="hidden" name="updatedAt" value={updatedAt} />}
      {state.conflict && (
        <p className={styles.conflict} role="alert">
          {state.message}{' '}
          <button type="button" className={styles.link} onClick={() => window.location.reload()}>
            Reload
          </button>
        </p>
      )}

      <section className={styles.panel}>
        <h2>Code and discount</h2>
        <p className={styles.summary}>
          {summary} on {scope}
          {v.minOrder ? `, orders from ₹${v.minOrder}` : ''}.
        </p>
        <div className={styles.grid}>
          <TextField name="code" label="Code" required maxLength={20} value={v.code} onChange={(e) => set('code', e.target.value.toUpperCase().replace(/\s/g, ''))} error={errors.code} hint="What shoppers type. Not case-sensitive." />
          <SelectField
            name="type"
            label="Type"
            value={v.type}
            onChange={(e) => set('type', e.target.value as CouponFormValues['type'])}
            options={[
              { value: 'PERCENT', label: 'Percentage off' },
              { value: 'FLAT', label: 'Flat amount off' },
            ]}
          />
          <TextField name="value" label={v.type === 'PERCENT' ? 'Percent off' : 'Amount off ₹'} inputMode="decimal" required value={v.value} onChange={(e) => set('value', e.target.value)} error={errors.value} />
          {v.type === 'PERCENT' && (
            <TextField name="maxDiscount" label="Maximum discount ₹" inputMode="decimal" placeholder="No cap" value={v.maxDiscount} onChange={(e) => set('maxDiscount', e.target.value)} error={errors.maxDiscount} />
          )}
          <TextField name="minOrder" label="Minimum order ₹" inputMode="decimal" placeholder="None" value={v.minOrder} onChange={(e) => set('minOrder', e.target.value)} error={errors.minOrder} hint="Bag subtotal before the discount." />
        </div>
        <TextareaField name="description" label="Note (staff only)" rows={2} maxLength={200} value={v.description} onChange={(e) => set('description', e.target.value)} error={errors.description} />
      </section>

      <section className={styles.panel}>
        <h2>When and how often</h2>
        <div className={styles.grid}>
          <TextField name="startsAt" label="Starts (India time)" type="datetime-local" value={v.startsAt} onChange={(e) => set('startsAt', e.target.value)} error={errors.startsAt} hint="Empty = now." />
          <TextField name="endsAt" label="Ends (India time)" type="datetime-local" value={v.endsAt} onChange={(e) => set('endsAt', e.target.value)} error={errors.endsAt} hint="Empty = never." />
          <TextField name="usageLimit" label="Total uses" inputMode="numeric" placeholder="Unlimited" value={v.usageLimit} onChange={(e) => set('usageLimit', e.target.value)} error={errors.usageLimit} />
          <TextField name="perUserLimit" label="Uses per customer" inputMode="numeric" placeholder="Unlimited" value={v.perUserLimit} onChange={(e) => set('perUserLimit', e.target.value)} error={errors.perUserLimit} hint="Matched by account or email." />
        </div>
        <CheckboxField name="firstOrderOnly" label="First order only (customers who have never paid for an order)" checked={v.firstOrderOnly} onChange={(e) => set('firstOrderOnly', e.target.checked)} />
        <CheckboxField name="isActive" label="Active (untick to pause)" checked={v.isActive} onChange={(e) => set('isActive', e.target.checked)} />
        {usage && (
          <p className={styles.hint}>
            Used {usage.used} time{usage.used === 1 ? '' : 's'}
            {usage.reserved ? `, ${usage.reserved} more held by unpaid orders` : ''}.
          </p>
        )}
      </section>

      <section className={styles.panel}>
        <h2>Which items</h2>
        <p className={styles.hint}>Choose nothing for the whole catalogue. A category includes its subcategories.</p>
        <CheckboxField name="excludeDiscounted" label="Exclude items already on sale (selling below MRP)" checked={v.excludeDiscounted} onChange={(e) => set('excludeDiscounted', e.target.checked)} />
        <fieldset className={styles.pick}>
          <legend>Categories</legend>
          {categories.map((c) => (
            <label key={c.value}>
              <input type="checkbox" name="categoryIds" value={c.value} checked={v.categoryIds.includes(c.value)} onChange={() => toggle('categoryIds', c.value)} />
              {c.label}
            </label>
          ))}
          {errors.categoryIds && <p className={styles.err}>{errors.categoryIds}</p>}
        </fieldset>
        <fieldset className={styles.pick}>
          <legend>Products</legend>
          <input className={styles.filter} placeholder="Find a product…" value={productFilter} onChange={(e) => setProductFilter(e.target.value)} aria-label="Find a product" />
          {shownProducts.map((p) => (
            <label key={p.value}>
              <input type="checkbox" name="productIds" value={p.value} checked={v.productIds.includes(p.value)} onChange={() => toggle('productIds', p.value)} />
              {p.label}
            </label>
          ))}
          {/* Selected products hidden by the filter still post. */}
          {v.productIds
            .filter((pid) => !shownProducts.some((p) => p.value === pid))
            .map((pid) => (
              <input key={pid} type="hidden" name="productIds" value={pid} />
            ))}
          {errors.productIds && <p className={styles.err}>{errors.productIds}</p>}
        </fieldset>
      </section>

      <div className={styles.actions}>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : id ? 'Save coupon' : 'Create coupon'}
        </Button>
        {id && (
          <ConfirmDialog
            title={usage && (usage.orders > 0 || usage.used > 0) ? 'Archive this coupon?' : 'Delete this coupon?'}
            description={
              usage && (usage.orders > 0 || usage.used > 0)
                ? 'It has been used, so it will be archived (hidden and unusable). Orders that used it keep their discount.'
                : 'It has never been used, so it will be deleted. Bags that applied it lose the discount.'
            }
            confirmLabel={usage && (usage.orders > 0 || usage.used > 0) ? 'Archive' : 'Delete'}
            tone="danger"
            onConfirm={async () => {
              const r = await deleteCouponAction(id);
              if (!r.ok) throw new Error(r.message);
              toast.show(r.message);
              router.push('/admin/coupons');
            }}
            trigger={(open) => (
              <Button type="button" variant="danger" onClick={open}>
                {usage && (usage.orders > 0 || usage.used > 0) ? 'Archive' : 'Delete'}
              </Button>
            )}
          />
        )}
      </div>
    </form>
  );
}
