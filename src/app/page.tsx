import { AnnouncementBar } from '@/components/AnnouncementBar';
import { Intro, Hero, Marquee } from '@/components/Header';
import { Nav } from '@/components/Nav';
import { Footer } from '@/components/Footer';
import { Rack, Collection, Manifesto, Features, Newsletter } from '@/components/Sections';
import { MarqueeStrip } from '@/components/home/MarqueeStrip';
import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/JsonLd';
import { siteUrl } from '@/lib/site';
import { getHomeContent } from '@/server/content/content';
import { getHomeStrips } from '@/server/home/strips';
import { siteJsonLd } from '@/server/seo/site-jsonld';
import { getSettings } from '@/server/settings';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default async function HomePage() {
  // Admin › Homepage content; with nothing live each section shows its built-in content.
  const [content, settings, strips] = await Promise.all([getHomeContent(), getSettings(), getHomeStrips()]);
  return (
    <>
      <Intro />
      <AnnouncementBar announcement={content.announcement} />
      <Nav />
      <main id="main">
        <Hero content={content.hero} />
        <Marquee />
        <Rack />
        {strips.mixed[0] && <MarqueeStrip items={strips.mixed[0].items} label="New in" />}
        <Collection tiles={content.collections} />
        {strips.mixed[1] && <MarqueeStrip items={strips.mixed[1].items} label="More to shop" speed={60} />}
        <Manifesto />
        <Features />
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
