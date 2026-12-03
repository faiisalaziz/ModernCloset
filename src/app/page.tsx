import { AnnouncementBar } from '@/components/AnnouncementBar';
import { Intro, Nav, Hero, Marquee } from '@/components/Header';
import { Rack, Collection, Manifesto, Features, Newsletter, Footer } from '@/components/Sections';
import { getHomeContent } from '@/server/content/content';

export default async function HomePage() {
  // Admin › Homepage content; with nothing live each section shows its built-in content.
  const content = await getHomeContent();
  return (
    <>
      <Intro />
      <AnnouncementBar announcement={content.announcement} />
      <Nav />
      <main>
        <Hero content={content.hero} />
        <Marquee />
        <Rack />
        <Collection tiles={content.collections} />
        <Manifesto />
        <Features />
        <Newsletter />
      </main>
      <Footer />
    </>
  );
}
