import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/content/content.module.css';
import { JsonLd } from '@/components/seo/JsonLd';
import { siteUrl } from '@/lib/site';
import { getActiveStores, mapLink } from '@/server/content/stores';
import { getSettings } from '@/server/settings';

export const metadata: Metadata = {
  title: 'Find a store',
  description: 'Visit a Modern Closet store: addresses, opening hours and directions.',
  alternates: { canonical: '/stores' },
};

export default async function StoresPage() {
  const [stores, settings] = await Promise.all([getActiveStores(), getSettings()]);
  const byCity = new Map<string, typeof stores>();
  for (const s of stores) byCity.set(s.city, [...(byCity.get(s.city) ?? []), s]);

  // ClothingStore structured data, one per shop (real addresses only).
  const jsonLd = stores.map((s) => ({
    '@context': 'https://schema.org',
    '@type': 'ClothingStore',
    name: s.name,
    url: `${siteUrl()}/stores`,
    ...(s.phone ? { telephone: s.phone } : {}),
    address: { '@type': 'PostalAddress', streetAddress: [s.line1, s.line2].filter(Boolean).join(', '), addressLocality: s.city, addressRegion: s.state, postalCode: s.pincode, addressCountry: 'IN' },
    parentOrganization: { '@type': 'Organization', name: settings['business.name'] },
  }));

  return (
    <div className={styles.page}>
      <p className={styles.eyebrow}>Stores</p>
      <h1 className={styles.title}>
        Come in, <em>try it on</em>
      </h1>
      <p className={styles.lede}>Feel the fabrics and find your fit in person. Stock in our stores is separate from the website, so call ahead if you’re after something specific.</p>
      {stores.length === 0 ? (
        <div className={styles.card}>
          <h2>Our stores are coming soon</h2>
          <p>
            Meanwhile, <Link href="/shop">shop online</Link> with delivery across India, or <Link href="/contact">get in touch</Link>.
          </p>
        </div>
      ) : (
        [...byCity.entries()].map(([city, list]) => (
          <section key={city} aria-labelledby={`city-${list[0]!.id}`} style={{ marginBottom: 36 }}>
            <h2 id={`city-${list[0]!.id}`} className={styles.faqGroup}>
              {city}
            </h2>
            <div className={styles.stores}>
              {list.map((s) => (
                <article key={s.id} className={styles.store}>
                  <h2>{s.name}</h2>
                  <address>
                    {s.line1}
                    {s.line2 && (
                      <>
                        <br />
                        {s.line2}
                      </>
                    )}
                    <br />
                    {s.city}, {s.state} {s.pincode}
                  </address>
                  {s.hours && <p className={styles.hours}>{s.hours}</p>}
                  <div className={styles.links}>
                    <a className="btn btn--solid" href={mapLink(s)} target="_blank" rel="noopener noreferrer">
                      Directions
                    </a>
                    {s.phone && (
                      <a className="btn" href={`tel:${s.phone.replace(/[^+0-9]/g, '')}`}>
                        Call {s.phone}
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))
      )}
      {jsonLd.length > 0 && <JsonLd data={jsonLd} />}
    </div>
  );
}
