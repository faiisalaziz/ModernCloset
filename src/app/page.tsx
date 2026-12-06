import { AnnouncementBar } from '@/components/AnnouncementBar';
import { Nav } from '@/components/Nav';
import { Footer } from '@/components/Footer';
import { Newsletter } from '@/components/Newsletter';
import { EditorialBlocks, type EditorialBlock } from '@/components/home/EditorialBlocks';
import { HomeHero } from '@/components/home/HomeHero';
import { MarqueeStrip } from '@/components/home/MarqueeStrip';
import { ProductRow } from '@/components/home/ProductRow';
import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/JsonLd';
import { siteUrl } from '@/lib/site';
import { getHomeContent } from '@/server/content/content';
import { getHomeStrips, type StripItem } from '@/server/home/strips';
import { getStoreMenu } from '@/server/shop/menu';
import { siteJsonLd } from '@/server/seo/site-jsonld';
import { getSettings } from '@/server/settings';

export const metadata: Metadata = { alternates: { canonical: '/' } };

/** Strips repeat short lists to fill their loop; the row and hero want each product once. */
function unique(items: StripItem[]): StripItem[] {
  const seen = new Set<string>();
  return items.filter((p) => !seen.has(p.id) && seen.add(p.id));
}

export default async function HomePage() {
  // Admin › Homepage content; with nothing live each block uses our own products and built-in wording.
  const [content, settings, strips, menu] = await Promise.all([getHomeContent(), getSettings(), getHomeStrips(), getStoreMenu().catch(() => [])]);
  const newest = unique(strips.mixed[0]?.items ?? []);
  const heroPhotos = newest.flatMap((p) => (p.image ? [p.image] : [])).slice(0, 2);

  // Editorial blocks: the collections from Admin › Homepage that have a photo, else one block per category.
  const cms: EditorialBlock[] = content.collections
    .filter((c) => c.imageUrl && !c.usePuffer)
    .map((c) => ({ key: c.id, title: c.title, text: null, href: c.linkUrl, image: { url: c.imageUrl!, alt: c.imageAlt ?? c.title } }));
  const fromMenu: EditorialBlock[] = menu.map((c) => ({
    key: c.slug,
    title: c.name,
    text: `${c.count} ${c.count === 1 ? 'piece' : 'pieces'}${c.children.length ? ` · ${c.children.map((s) => s.name).join(', ')}` : ''}`,
    href: `/shop/${c.slug}`,
    image: c.image ? { url: c.image.url, alt: c.image.alt } : null,
  }));
  const blocks = (cms.length ? cms : fromMenu).slice(0, 5);

  return (
    <>
      <AnnouncementBar announcement={content.announcement} />
      <Nav />
      <main id="main">
        <HomeHero content={content.hero} photos={heroPhotos} />
        <ProductRow title="New arrivals" href="/shop" items={newest.slice(0, 12)} />
        <EditorialBlocks blocks={blocks} />
        {strips.categories.map((s) => (
          <MarqueeStrip key={s.key} items={s.items} title={s.title} href={s.href} />
        ))}
        <Newsletter />
      </main>
      <Footer />
      <JsonLd data={siteJsonLd(siteUrl(), settings)} />
    </>
  );
}
