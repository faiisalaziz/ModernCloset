// Contact-form and newsletter constants the browser needs (no Zod: schemas live in rules.ts).

export const CONTACT_TOPICS = [
  { value: 'order', label: 'An order I placed' },
  { value: 'returns', label: 'Returns, exchanges or refunds' },
  { value: 'product', label: 'A product or sizing' },
  { value: 'stores', label: 'Our stores' },
  { value: 'business', label: 'Business or press' },
  { value: 'other', label: 'Something else' },
] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number]['value'];
export const topicLabel = (v: string) => CONTACT_TOPICS.find((t) => t.value === v)?.label ?? 'Something else';

/** The honeypot field: hidden from people, filled in by many bots. */
export const HONEYPOT_FIELD = 'website';

/** What a newsletter sign-up agrees to. Stored with each sign-up, so change it only with care. */
export const NEWSLETTER_CONSENT = 'Email me about new drops and offers from Modern Closet. I can opt out at any time.';
