// Store settings, kept in the `Setting` table (key → JSON value).
// Each key has a schema and a default; a missing or invalid value falls back to the default,
// so the store keeps working even before anything is configured.
import { z } from 'zod';
import { db } from '@/lib/db';
import type { GstConfig } from '@/server/tax/gst';

const paise = z.number().int().nonnegative();
const bps = z.number().int().min(0).max(10_000);

export const SETTING_SCHEMAS = {
  /** Apparel GST slabs by selling price per piece. Confirm with your CA. */
  'gst.slabs': z
    .array(z.object({ upToPaise: paise.nullable(), rateBps: bps }))
    .min(1)
    .refine((s) => s.some((x) => x.upToPaise === null), 'Needs one open-ended slab (upToPaise: null)'),
  /** Fallback rate when slabs can't be used. */
  'gst.defaultRateBps': bps,
  /** Catalogue prices include GST (usual in India). */
  'gst.pricesIncludeGst': z.boolean(),
  /** Charge GST on the shipping fee too, at the highest rate among the order's items. Ask your CA. */
  'gst.shippingTaxable': z.boolean(),
  'shipping.flatFeePaise': paise,
  /** Orders at or above this subtotal ship free; null = never free. */
  'shipping.freeAbovePaise': paise.nullable(),
  /** Estimated delivery window shown on product pages, in days after ordering. */
  'shipping.deliveryDaysMin': z.number().int().min(0).max(60),
  'shipping.deliveryDaysMax': z.number().int().min(0).max(60),
  /** Unpaid orders release their reserved stock after this many minutes. */
  'orders.expiryMinutes': z.number().int().min(5).max(24 * 60),
  'business.name': z.string().min(1).max(100),
  'business.gstin': z.string(), // 15 characters once you have it
  'business.address': z.string(),
  /** Business's state, used to decide CGST+SGST (same state) vs IGST (other state). */
  'business.state': z.string(),
  'invoice.prefix': z.string().regex(/^[A-Z0-9]{1,10}$/),
  /** Size lists offered in the variant builder (more can be typed per product). */
  'catalog.sizeGroups': z
    .array(z.object({ name: z.string().min(1).max(40), sizes: z.array(z.string().trim().min(1).max(12)).min(1).max(40) }))
    .min(1),
  /** First part of generated SKUs: MC-JAC-BLK-M-014. */
  'catalog.skuBrand': z.string().regex(/^[A-Z0-9]{1,6}$/),
  /** Most units of one variant a shopper can have in the cart. */
  'cart.maxQtyPerItem': z.number().int().min(1).max(99),
  /** A variant at or below this stock shows a low-stock warning. */
  'inventory.lowStockThreshold': z.number().int().min(0).max(10_000),
  /** Who gets store alerts (new order, low stock, payment issues). Empty = every ADMIN. */
  'email.alertRecipients': z.array(z.email()).max(10),
  /** Days after delivery a customer can ask for a return or exchange (until the end of that day, India time). */
  'returns.windowDays': z.number().int().min(0).max(90),
  /** Reasons customers choose from (code is stored on the request). */
  'returns.reasons': z.array(z.object({ code: z.string().regex(/^[a-z0-9_]{2,40}$/), label: z.string().min(2).max(80) })).min(1).max(12),
  /** Refund the shipping charge too, when every item of the order has been returned. */
  'returns.refundShipping': z.boolean(),
  /** Shown on Contact, the footer and the policies. Empty = not shown. */
  'contact.email': z.union([z.literal(''), z.email()]),
  'contact.phone': z.string().max(20),
  /** Support hours, e.g. "Mon–Sat, 10 am – 6 pm". */
  'contact.hours': z.string().max(80),
  /** Instagram handle without @. */
  'social.instagram': z.string().regex(/^[A-Za-z0-9._]{0,30}$/),
  /** Grievance officer (Consumer Protection (E-Commerce) Rules, 2020). Shown on Contact and the policies. */
  'legal.grievanceName': z.string().max(80),
  'legal.grievanceEmail': z.union([z.literal(''), z.email()]),
} as const;

export type SettingKey = keyof typeof SETTING_SCHEMAS;
export type Settings = { [K in SettingKey]: z.infer<(typeof SETTING_SCHEMAS)[K]> };

export const DEFAULT_SETTINGS: Settings = {
  'gst.slabs': [
    { upToPaise: 250_000, rateBps: 500 }, // up to ₹2,500 per piece → 5%
    { upToPaise: null, rateBps: 1800 }, // above → 18%
  ],
  'gst.defaultRateBps': 500,
  'gst.pricesIncludeGst': true,
  'gst.shippingTaxable': false,
  'shipping.flatFeePaise': 9_900, // ₹99
  'shipping.freeAbovePaise': 149_900, // free from ₹1,499
  'shipping.deliveryDaysMin': 3,
  'shipping.deliveryDaysMax': 7,
  'orders.expiryMinutes': 30,
  'business.name': 'Modern Closet',
  'business.gstin': '',
  'business.address': '',
  'business.state': '',
  'invoice.prefix': 'MC',
  'catalog.sizeGroups': [
    { name: 'Tops', sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'] },
    { name: 'Bottoms (waist)', sizes: ['28', '30', '32', '34', '36', '38', '40'] },
    { name: 'Accessories', sizes: ['Free Size'] },
  ],
  'catalog.skuBrand': 'MC',
  'inventory.lowStockThreshold': 5,
  'cart.maxQtyPerItem': 5,
  'email.alertRecipients': [],
  'returns.windowDays': 7,
  'returns.reasons': [
    { code: 'wrong_size', label: 'Wrong size' },
    { code: 'defective_or_damaged', label: 'Defective or damaged' },
    { code: 'not_as_shown', label: 'Not as shown' },
    { code: 'changed_my_mind', label: 'Changed my mind' },
  ],
  'returns.refundShipping': false,
  'contact.email': '',
  'contact.phone': '',
  'contact.hours': '',
  'social.instagram': '',
  'legal.grievanceName': '',
  'legal.grievanceEmail': '',
};

/** All settings, with defaults for anything missing or invalid. */
export async function getSettings(): Promise<Settings> {
  const rows = await db.setting.findMany({ where: { key: { in: Object.keys(SETTING_SCHEMAS) } } });
  const settings = { ...DEFAULT_SETTINGS } as Record<SettingKey, unknown>;
  for (const row of rows) {
    const key = row.key as SettingKey;
    const parsed = SETTING_SCHEMAS[key].safeParse(row.value);
    if (parsed.success) settings[key] = parsed.data;
    else console.warn(`Setting "${key}" is invalid, using the default.`, parsed.error.issues[0]?.message);
  }
  return settings as Settings;
}

export function gstConfig(settings: Settings): GstConfig {
  return { slabs: settings['gst.slabs'], pricesIncludeGst: settings['gst.pricesIncludeGst'] };
}
