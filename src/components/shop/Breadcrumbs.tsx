import Link from 'next/link';
import { JsonLd } from '@/components/seo/JsonLd';
import styles from './shop.module.css';

export type Crumb = { name: string; href: string };

/** Visible breadcrumbs plus the same trail as structured data for search engines. */
export function Breadcrumbs({ items, siteUrl }: { items: Crumb[]; siteUrl: string }) {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: new URL(c.href, siteUrl).toString() })),
  };
  return (
    <nav aria-label="Breadcrumb" className={styles.crumbs}>
      <ol>
        {items.map((c, i) =>
          i === items.length - 1 ? (
            <li key={c.href} aria-current="page">
              {c.name}
            </li>
          ) : (
            <li key={c.href}>
              <Link href={c.href}>{c.name}</Link>
            </li>
          ),
        )}
      </ol>
      <JsonLd data={jsonLd} />
    </nav>
  );
}
