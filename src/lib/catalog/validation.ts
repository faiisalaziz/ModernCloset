// Product and variant input rules. Shared so the browser can show the same messages,
// but always re-checked on the server (and by database CHECK constraints).
import { z } from 'zod';
import { rupeesToPaise } from '@/lib/money';
import { SKU_PATTERN } from './sku';

const PRODUCT_STATUS = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;
const PRODUCT_TAGS = ['NEW', 'BESTSELLER', 'LIMITED'] as const;

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optionalText = (max: number) => z.preprocess(blank, z.string().trim().max(max, { error: `Use ${max} characters or fewer.` }).optional());

/** Rupee text → paise (required). */
function money(label: string) {
  return z
    .union([z.string(), z.number()])
    .default('')
    .transform((v, ctx) => {
      const paise = rupeesToPaise(v);
      if (paise === null) {
        ctx.addIssue({ code: 'custom', message: `Enter ${label} in rupees, e.g. 1499 or 1499.50.` });
        return z.NEVER;
      }
      if (paise <= 0) {
        ctx.addIssue({ code: 'custom', message: `${label[0]!.toUpperCase()}${label.slice(1)} must be more than ₹0.` });
        return z.NEVER;
      }
      return paise;
    });
}

/** Rupee text → paise, or undefined when left empty. */
const optionalMoney = (label: string) => z.preprocess(blank, money(label).optional());

/** "12" or "12.5" (percent) → basis points. */
const gstPercent = z.preprocess(
  blank,
  z
    .string()
    .regex(/^\d{1,2}(\.\d{1,2})?$/, { error: 'Enter a GST % like 5 or 18.' })
    .transform((s) => Math.round(Number(s) * 100))
    .refine((bps) => bps <= 2800, { error: 'GST can be at most 28%.' })
    .optional(),
);

export const productInputSchema = z
  .object({
    name: z.string().trim().min(1, { error: 'Enter a product name.' }).max(150, { error: 'Use 150 characters or fewer.' }),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(1, { error: 'Enter a URL slug.' })
      .max(160)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { error: 'Use lowercase letters, numbers and single dashes, e.g. quilted-puffer-jacket.' }),
    categoryId: z.string().min(1, { error: 'Choose a category.' }),
    status: z.enum(PRODUCT_STATUS).default('DRAFT'),
    tags: z.array(z.enum(PRODUCT_TAGS)).max(3).default([]),
    // India time: "2026-12-20T18:00" (from the form) or a plain date (= midnight IST).
    launchAt: z.preprocess(
      (v) => {
        const s = blank(v);
        if (typeof s !== 'string') return s;
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00:00+05:30`;
        if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return `${s}:00+05:30`;
        return s;
      },
      z.coerce.date({ error: 'Enter a valid date and time.' }).optional(),
    ),
    // "Coming soon" before launch instead of hidden.
    showBeforeLaunch: z.boolean().default(false),
    description: optionalText(20_000),
    fabric: optionalText(200),
    fit: optionalText(100),
    careInstructions: optionalText(2_000),
    defaultMrp: optionalMoney('the MRP'),
    defaultPrice: optionalMoney('the selling price'),
    gstRateOverride: gstPercent,
    // HSN for GST invoices: 4, 6 or 8 digits (e.g. 6109 for T-shirts). Required to publish.
    hsnCode: z.preprocess(
      blank,
      z
        .string()
        .trim()
        .regex(/^(\d{4}|\d{6}|\d{8})$/, { error: 'HSN codes are 4, 6 or 8 digits, e.g. 6109.' })
        .optional(),
    ),
    // Final sale: can't be returned or exchanged.
    nonReturnable: z.boolean().default(false),
    seoTitle: optionalText(70),
    seoDescription: optionalText(160),
    sizeGuideId: z.preprocess(blank, z.string().optional()),
    sizeGuideNote: optionalText(200),
  })
  .superRefine((p, ctx) => {
    if (p.defaultMrp && p.defaultPrice && p.defaultPrice > p.defaultMrp) {
      ctx.addIssue({ code: 'custom', path: ['defaultPrice'], message: 'Selling price can’t be more than the MRP.' });
    }
  });

export type ProductInput = z.infer<typeof productInputSchema>;

export const variantInputSchema = z
  .object({
    id: z.string().optional(),
    colorId: z.string().min(1, { error: 'Choose a colour.' }),
    size: z.string().trim().min(1, { error: 'Enter a size.' }).max(12, { error: 'Sizes are at most 12 characters.' }),
    sku: z
      .string()
      .trim()
      .toUpperCase()
      .regex(SKU_PATTERN, { error: 'SKU: capital letters, numbers and dashes only (max 40).' }),
    mrp: money('the MRP'),
    price: money('the price'),
    stock: z.preprocess(
      (v) => (typeof v === 'string' ? v.trim() : v),
      z.coerce
        .number({ error: 'Stock must be a whole number.' })
        .int({ error: 'Stock must be a whole number.' })
        .min(0, { error: 'Stock can’t be below 0.' })
        .max(1_000_000),
    ),
    originalStock: z.number().int().min(0).default(0),
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.price > v.mrp) ctx.addIssue({ code: 'custom', path: ['price'], message: 'Price can’t be more than the MRP.' });
  });

export const variantsInputSchema = z
  .array(variantInputSchema)
  .max(300, { error: 'At most 300 variants per product.' })
  .superRefine((list, ctx) => {
    const combos = new Map<string, number>();
    const skus = new Map<string, number>();
    list.forEach((v, i) => {
      const combo = `${v.colorId}::${v.size.toUpperCase()}`;
      if (combos.has(combo)) ctx.addIssue({ code: 'custom', path: [i, 'size'], message: 'This colour and size is listed twice.' });
      else combos.set(combo, i);
      if (skus.has(v.sku)) ctx.addIssue({ code: 'custom', path: [i, 'sku'], message: 'This SKU is used twice.' });
      else skus.set(v.sku, i);
    });
  });

export type VariantInput = z.infer<typeof variantInputSchema>;

/** Zod issues → { "name": "...", "variants.3.price": "..." } (first message per field). */
export function issuesToErrors(error: z.ZodError, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = [prefix, ...issue.path.map(String)].filter(Boolean).join('.') || 'form';
    out[key] ??= issue.message;
  }
  return out;
}
