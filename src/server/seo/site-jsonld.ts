// Organization + WebSite structured data for the homepage. Only real details from Settings: empty
// fields are left out rather than invented.
import type { Settings } from '@/server/settings';

export function siteJsonLd(base: string, s: Pick<Settings, 'business.name' | 'contact.email' | 'contact.phone' | 'social.instagram'>) {
  const sameAs = s['social.instagram'] ? [`https://www.instagram.com/${s['social.instagram']}/`] : [];
  const contact =
    s['contact.email'] || s['contact.phone']
      ? [
          {
            '@type': 'ContactPoint',
            contactType: 'customer service',
            areaServed: 'IN',
            availableLanguage: ['en', 'hi'],
            ...(s['contact.email'] ? { email: s['contact.email'] } : {}),
            ...(s['contact.phone'] ? { telephone: s['contact.phone'] } : {}),
          },
        ]
      : [];
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': `${base}/#organization`,
      name: s['business.name'],
      url: `${base}/`,
      logo: `${base}/apple-icon`,
      ...(sameAs.length ? { sameAs } : {}),
      ...(contact.length ? { contactPoint: contact } : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': `${base}/#website`,
      name: s['business.name'],
      url: `${base}/`,
      inLanguage: 'en-IN',
      publisher: { '@id': `${base}/#organization` },
      potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${base}/search?q={search_term_string}` }, 'query-input': 'required name=search_term_string' },
    },
  ];
}
