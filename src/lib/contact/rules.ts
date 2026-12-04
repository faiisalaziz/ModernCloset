// Contact form and newsletter sign-up rules (used by the browser form and the server).
import { z } from 'zod';
import { CONTACT_TOPICS, HONEYPOT_FIELD, type ContactTopic } from './constants';
export { CONTACT_TOPICS, HONEYPOT_FIELD, NEWSLETTER_CONSENT, topicLabel, type ContactTopic } from './constants';

const optional = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, { error: message })
    .optional()
    .transform((s) => s || null);

export const contactSchema = z.strictObject({
  name: z.string().trim().min(1, { error: 'Enter your name.' }).max(80, { error: 'Use 80 characters or fewer.' }),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email({ error: 'Enter a valid email address.' })),
  phone: optional(20, 'Enter a valid phone number.').refine((s) => s === null || /^\+?[0-9][0-9 -]{6,18}$/.test(s), { error: 'Enter a valid phone number.' }),
  topic: z.enum(CONTACT_TOPICS.map((t) => t.value) as [ContactTopic, ...ContactTopic[]], { error: 'Choose what it’s about.' }),
  orderNumber: optional(30, 'That doesn’t look like an order number.')
    .transform((s) => s?.toUpperCase() ?? null)
    .refine((s) => s === null || /^[A-Z0-9-]{4,30}$/.test(s), { error: 'That doesn’t look like an order number, e.g. WEB-2026-000123.' }),
  message: z.string().trim().min(10, { error: 'Tell us a little more (at least 10 characters).' }).max(3000, { error: 'Keep it under 3,000 characters.' }),
  [HONEYPOT_FIELD]: z.string().max(500).optional(),
});
export type ContactInput = z.input<typeof contactSchema>;


export const newsletterSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email({ error: 'Enter a valid email address.' })),
  source: z.enum(['home', 'footer']).default('home'),
  [HONEYPOT_FIELD]: z.string().max(500).optional(),
});
