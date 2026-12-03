// The static content pages: one list for the footer, the sitemap and the policy menu.

export type InfoPage = { href: string; title: string; group: 'help' | 'company' | 'legal' };

export const POLICY_PAGES: InfoPage[] = [
  { href: '/shipping-policy', title: 'Shipping and delivery', group: 'help' },
  { href: '/returns-policy', title: 'Returns and refunds', group: 'help' },
  { href: '/cancellation-policy', title: 'Cancellations', group: 'help' },
  { href: '/privacy', title: 'Privacy policy', group: 'legal' },
  { href: '/terms', title: 'Terms of use', group: 'legal' },
];

export const INFO_PAGES: InfoPage[] = [
  { href: '/about', title: 'About us', group: 'company' },
  { href: '/stores', title: 'Find a store', group: 'company' },
  { href: '/contact', title: 'Contact us', group: 'help' },
  { href: '/faq', title: 'FAQ', group: 'help' },
  ...POLICY_PAGES,
];

/** When the policy wording last changed. Update it with every edit to a policy page. */
export const POLICIES_UPDATED = '2026-12-04';
