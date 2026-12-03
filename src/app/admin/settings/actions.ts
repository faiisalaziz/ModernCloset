'use server';

import { guardAction, isDenied } from '@/server/admin/guard';
import { saveSettings } from '@/server/settings-form';

export type SettingsState = { ok?: boolean; message?: string; errors?: Record<string, string>; savedAt?: number };

export async function saveSettingsAction(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const user = await guardAction('settings.manage');
  if (isDenied(user)) return user;
  const get = (k: string) => (typeof formData.get(k) === 'string' ? (formData.get(k) as string) : '');
  const r = await saveSettings(
    {
      businessName: get('businessName'),
      gstin: get('gstin'),
      address: get('address'),
      state: get('state'),
      defaultGstPercent: get('defaultGstPercent'),
      pricesIncludeGst: formData.get('pricesIncludeGst') === 'on',
      shippingTaxable: formData.get('shippingTaxable') === 'on',
      slabThreshold: get('slabThreshold'),
      slabLowPercent: get('slabLowPercent'),
      slabHighPercent: get('slabHighPercent'),
      flatFee: get('flatFee'),
      freeAbove: get('freeAbove'),
      expiryMinutes: get('expiryMinutes'),
      lowStockThreshold: get('lowStockThreshold'),
      alertEmails: get('alertEmails'),
      returnWindowDays: get('returnWindowDays'),
      returnReasons: get('returnReasons'),
      refundShipping: formData.get('refundShipping') === 'on',
      invoicePrefix: get('invoicePrefix'),
      contactEmail: get('contactEmail'),
      contactPhone: get('contactPhone'),
      contactHours: get('contactHours'),
      instagram: get('instagram'),
      grievanceName: get('grievanceName'),
      grievanceEmail: get('grievanceEmail'),
    },
    user,
  );
  if (!r.ok) return { ok: false, message: 'Please fix the highlighted fields.', errors: r.errors };
  return { ok: true, message: r.changed.length ? `Saved ${r.changed.length} change${r.changed.length === 1 ? '' : 's'}.` : 'Nothing changed.', savedAt: Date.now() };
}
