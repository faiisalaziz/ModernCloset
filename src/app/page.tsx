import { AnnouncementBar } from '@/components/AnnouncementBar';
import { Intro, Hero, Marquee } from '@/components/Header';
import { Nav } from '@/components/Nav';
import { Footer } from '@/components/Footer';
import { Rack, Collection, Manifesto, Features, Newsletter } from '@/components/Sections';
import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/JsonLd';
import { siteUrl } from '@/lib/site';
import { getHomeContent } from '@/server/content/content';
import { siteJsonLd } from '@/server/seo/site-jsonld';
import { getSettings } from '@/server/settings';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default async function HomePage() {
  // Admin › Homepage content; with nothing live each section shows its built-in content.
  const [content, settings] = await Promise.all([getHomeContent(), getSettings()]);
  return (
    <>
      <Intro />
      <AnnouncementBar announcement={content.announcement} />
      <Nav />
      <main id="main">
        <Hero content={content.hero} />
        <Marquee />
        <Rack />
        <Collection tiles={content.collections} />
        <Manifesto />
        <Features />
        <Newsletter />
      </main>
      <Footer />
      <JsonLd data={siteJsonLd(siteUrl(), settings)} />
    </>
  );
}
