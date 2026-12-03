// The admin Settings page: form rules and saving. Every changed key gets its own
// audit entry with the old and new value.
import { z } from 'zod';
import { db } from '@/lib/db';
import { findState, gstinProblem } from '@/lib/india';
import { paiseToRupeesInput, rupeesToPaise } from '@/lib/money';
import type { Prisma } from '@/generated/prisma/client';
import { logAudit } from '@/server/audit';
import { DEFAULT_SETTINGS, getSettings, SETTING_SCHEMAS, type SettingKey, type Settings } from '@/server/settings';

/** What the form shows and posts (all text, as typed). */
export type SettingsFormValues = {
  businessName: string;
  gstin: string;
  address: string;
  state: string;
  defaultGstPercent: string;
  pricesIncludeGst: boolean;
  shippingTaxable: boolean;
  slabThreshold: string;
  slabLowPercent: string;
  slabHighPercent: string;
  flatFee: string;
  freeAbove: string;
  expiryMinutes: string;
  lowStockThreshold: string;
  alertEmails: string;
  returnWindowDays: string;
  /** One reason per line. */
  returnReasons: string;
  refundShipping: boolean;
  invoicePrefix: string;
  contactEmail: string;
  contactPhone: string;
  contactHours: string;
  instagram: string;
  grievanceName: string;
  grievanceEmail: string;
};

const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((s) => !s || z.email().safeParse(s).success, { error: 'Enter a valid email address, or leave it empty.' });

/** "Wrong size" → "wrong_size" (the code stored on return requests). */
export const reasonCode = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);

const pct = (label: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,2}(\.\d{1,2})?$/, { error: `Enter ${label} as a percentage, e.g. 5 or 18.` })
    .transform((s) => Math.round(Number(s) * 100))
    .refine((b) => b <= 2800, { error: 'GST can be at most 28%.' });

const rupees = (label: string, { allowZero = true } = {}) =>
  z
    .string()
    .trim()
    .transform((s, ctx) => {
      const p = rupeesToPaise(s);
      if (p === null || (!allowZero && p === 0)) {
        ctx.addIssue({ code: 'custom', message: `Enter ${label} in rupees, e.g. 99 or 1499.` });
        return z.NEVER;
      }
      if (p > 10_000_000) {
        ctx.addIssue({ code: 'custom', message: `${label[0]!.toUpperCase()}${label.slice(1)} looks too large.` });
        return z.NEVER;
      }
      return p;
    });

export const settingsFormSchema = z
  .object({
    businessName: z.string().trim().min(1, { error: 'Enter the business name.' }).max(100, { error: 'Use 100 characters or fewer.' }),
    gstin: z.string().trim().toUpperCase().max(15, { error: 'A GSTIN has 15 characters.' }),
    address: z.string().trim().max(300, { error: 'Use 300 characters or fewer.' }),
    state: z.string().trim(),
    defaultGstPercent: pct('the default GST rate'),
    pricesIncludeGst: z.boolean(),
    shippingTaxable: z.boolean(),
    slabThreshold: rupees('the slab limit', { allowZero: false }),
    slabLowPercent: pct('the lower rate'),
    slabHighPercent: pct('the higher rate'),
    flatFee: rupees('the shipping fee'),
    freeAbove: z.string().trim(),
    expiryMinutes: z
      .string()
      .trim()
      .regex(/^\d{1,4}$/, { error: 'Enter whole minutes.' })
      .transform(Number)
      .refine((n) => n >= 5 && n <= 1440, { error: 'Between 5 and 1440 minutes (24 hours).' }),
    lowStockThreshold: z
      .string()
      .trim()
      .regex(/^\d{1,5}$/, { error: 'Enter a whole number, 0 to 10,000.' })
      .transform(Number)
      .refine((n) => n <= 10_000, { error: 'Enter a whole number, 0 to 10,000.' }),
    alertEmails: z
      .string()
      .trim()
      .max(600)
      .transform((s) => [...new Set(s.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))])
      .refine((list) => list.length <= 10, { error: 'At most 10 addresses.' })
      .refine((list) => list.every((e) => z.email().safeParse(e).success), { error: 'One of these isn’t a valid email address.' }),
    returnWindowDays: z
      .string()
      .trim()
      .regex(/^\d{1,2}$/, { error: 'Enter whole days, 0 to 90.' })
      .transform(Number)
      .refine((n) => n <= 90, { error: 'Enter whole days, 0 to 90.' }),
    // One reason per line; the code stored on requests is made from the wording.
    returnReasons: z
      .string()
      .transform((s) =>
        [...new Map(s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((label) => [reasonCode(label), label.slice(0, 80)] as const)).entries()]
          .filter(([code]) => code.length >= 2)
          .map(([code, label]) => ({ code, label })),
      )
      .refine((l) => l.length >= 1 && l.length <= 12, { error: 'Give 1 to 12 reasons, one per line.' }),
    refundShipping: z.boolean(),
    invoicePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{1,10}$/, { error: 'Use 1–10 capital letters or numbers, e.g. MC.' }),
    // Contact and legal (older forms without these fields keep empty values).
    contactEmail: optionalEmail.default(''),
    contactPhone: z
      .string()
      .trim()
      .regex(/^(\+?[0-9][0-9 -]{6,18})?$/, { error: 'Enter a phone number, e.g. +91 98765 43210.' })
      .default(''),
    contactHours: z.string().trim().max(80, { error: 'Use 80 characters or fewer.' }).default(''),
    instagram: z
      .string()
      .trim()
      .transform((s) => s.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/$/, ''))
      .pipe(z.string().regex(/^[A-Za-z0-9._]{0,30}$/, { error: 'Enter the handle, e.g. modern.closet.' }))
      .default(''),
    grievanceName: z.string().trim().max(80, { error: 'Use 80 characters or fewer.' }).default(''),
    grievanceEmail: optionalEmail.default(''),
  })
  .superRefine((v, ctx) => {
    if (v.state && !findState(v.state)) ctx.addIssue({ code: 'custom', path: ['state'], message: 'Choose a state from the list.' });
    if (v.gstin) {
      const problem = gstinProblem(v.gstin, v.state || undefined);
      if (problem) ctx.addIssue({ code: 'custom', path: ['gstin'], message: problem });
      if (!v.state) ctx.addIssue({ code: 'custom', path: ['state'], message: 'Choose the state your GSTIN is registered in.' });
    }
    if (v.freeAbove) {
      const p = rupeesToPaise(v.freeAbove);
      if (p === null || p === 0) ctx.addIssue({ code: 'custom', path: ['freeAbove'], message: 'Enter an amount in rupees, or leave empty for “never free”.' });
    }
  });

/** Form values → the stored settings they change. */
export function formToSettings(v: z.infer<typeof settingsFormSchema>): Partial<Settings> {
  return {
    'business.name': v.businessName,
    'business.gstin': v.gstin,
    'business.address': v.address,
    'business.state': v.state ? findState(v.state)!.name : '',
    'gst.defaultRateBps': v.defaultGstPercent,
    'gst.pricesIncludeGst': v.pricesIncludeGst,
    'gst.shippingTaxable': v.shippingTaxable,
    'gst.slabs': [
      { upToPaise: v.slabThreshold, rateBps: v.slabLowPercent },
      { upToPaise: null, rateBps: v.slabHighPercent },
    ],
    'shipping.flatFeePaise': v.flatFee,
    'shipping.freeAbovePaise': v.freeAbove ? rupeesToPaise(v.freeAbove) : null,
    'orders.expiryMinutes': v.expiryMinutes,
    'inventory.lowStockThreshold': v.lowStockThreshold,
    'email.alertRecipients': v.alertEmails,
    'returns.windowDays': v.returnWindowDays,
    'returns.reasons': v.returnReasons,
    'returns.refundShipping': v.refundShipping,
    'invoice.prefix': v.invoicePrefix,
    'contact.email': v.contactEmail,
    'contact.phone': v.contactPhone,
    'contact.hours': v.contactHours,
    'social.instagram': v.instagram,
    'legal.grievanceName': v.grievanceName,
    'legal.grievanceEmail': v.grievanceEmail,
  };
}

const pctText = (bps: number) => String(bps / 100);

/** Stored settings → what the form shows. */
export function settingsToForm(s: Settings): SettingsFormValues {
  const slabs = [...s['gst.slabs']].sort((a, b) => (a.upToPaise ?? Infinity) - (b.upToPaise ?? Infinity));
  const low = slabs.find((x) => x.upToPaise !== null) ?? { upToPaise: 250_000, rateBps: 500 };
  const high = slabs.find((x) => x.upToPaise === null) ?? { upToPaise: null, rateBps: 1800 };
  return {
    businessName: s['business.name'],
    gstin: s['business.gstin'],
    address: s['business.address'],
    state: s['business.state'],
    defaultGstPercent: pctText(s['gst.defaultRateBps']),
    pricesIncludeGst: s['gst.pricesIncludeGst'],
    shippingTaxable: s['gst.shippingTaxable'],
    slabThreshold: paiseToRupeesInput(low.upToPaise),
    slabLowPercent: pctText(low.rateBps),
    slabHighPercent: pctText(high.rateBps),
    flatFee: paiseToRupeesInput(s['shipping.flatFeePaise']),
    freeAbove: paiseToRupeesInput(s['shipping.freeAbovePaise']),
    expiryMinutes: String(s['orders.expiryMinutes']),
    lowStockThreshold: String(s['inventory.lowStockThreshold']),
    alertEmails: s['email.alertRecipients'].join(', '),
    returnWindowDays: String(s['returns.windowDays']),
    returnReasons: s['returns.reasons'].map((r) => r.label).join('\n'),
    refundShipping: s['returns.refundShipping'],
    invoicePrefix: s['invoice.prefix'],
    contactEmail: s['contact.email'],
    contactPhone: s['contact.phone'],
    contactHours: s['contact.hours'],
    instagram: s['social.instagram'],
    grievanceName: s['legal.grievanceName'],
    grievanceEmail: s['legal.grievanceEmail'],
  };
}

export type SaveSettingsResult = { ok: true; changed: SettingKey[] } | { ok: false; errors: Record<string, string> };

export async function saveSettings(raw: Record<string, unknown>, actor: { id: string }): Promise<SaveSettingsResult> {
  const parsed = settingsFormSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0] ?? 'form')] ??= i.message;
    return { ok: false, errors };
  }
  const next = formToSettings(parsed.data);
  const current = await getSettings();
  const changed = (Object.keys(next) as SettingKey[]).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(current[k]));

  await db.$transaction(async (tx) => {
    for (const key of changed) {
      const value = SETTING_SCHEMAS[key].parse(next[key]) as Prisma.InputJsonValue; // final guard
      await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
      await logAudit({ tx, actor, action: 'settings.update', entity: 'Setting', entityId: key, before: { value: current[key] }, after: { value: next[key] } });
    }
  });
  return { ok: true, changed };
}

export { DEFAULT_SETTINGS };
