// Checkout form rules, shared by the browser (instant feedback) and the server (the real check).
import { z } from 'zod';
import { findState, PINCODE_PATTERN } from '@/lib/india';

/** "+91 98765 43210", "098765-43210" → "9876543210". Indian mobiles start with 6–9. */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
}

const phone = z
  .string()
  .trim()
  .max(20)
  .transform(normalizePhone)
  .pipe(z.string().regex(/^[6-9]\d{9}$/, { error: 'Enter a 10-digit Indian mobile number.' }));

const text = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, { error: `Enter ${label}.` })
    .max(max, { error: `${label[0]!.toUpperCase()}${label.slice(1)} is too long.` });

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: 'This is too long.' })
    .optional()
    .transform((v) => (v ? v : null));

export const contactSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).email({ error: 'Enter a valid email address.' }),
  phone,
});

export const addressSchema = z.strictObject({
  fullName: text('the full name', 80),
  phone,
  line1: text('the house number and street', 120),
  line2: optionalText(120),
  landmark: optionalText(80),
  city: text('the city', 60),
  state: z
    .string()
    .trim()
    .refine((s) => !!findState(s), { error: 'Choose a state.' })
    .transform((s) => findState(s)!.name),
  pincode: z.string().trim().regex(PINCODE_PATTERN, { error: 'Enter a valid 6-digit pincode.' }),
});

export type AddressInput = z.input<typeof addressSchema>;
export type Address = z.output<typeof addressSchema>;

/** The body of POST /api/checkout/create-order. No prices or totals: the server works those out. */
export const createOrderSchema = z.strictObject({
  idempotencyKey: z.string().uuid({ error: 'Missing checkout key. Please reload the page.' }),
  /** Fingerprint of the totals the shopper was shown; a mismatch means "confirm the new total". */
  quoteFingerprint: z.string().regex(/^[a-f0-9]{64}$/, { error: 'Please review your order again.' }),
  contact: contactSchema,
  address: z.union([z.strictObject({ savedAddressId: z.string().trim().min(1).max(40) }), addressSchema]),
  saveAddress: z.boolean().default(false),
});

export const quoteSchema = z.strictObject({
  pincode: z.string().trim().regex(PINCODE_PATTERN, { error: 'Enter a valid 6-digit pincode.' }),
  state: z.string().trim().max(60).optional(),
});
