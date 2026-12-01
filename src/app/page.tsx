import { Intro, Nav, Hero, Marquee } from '@/components/Header';
import { Rack, Collection, Manifesto, Features, Newsletter, Footer } from '@/components/Sections';

export default function HomePage() {
  return (
    <>
      <Intro />
      <Nav />
      <main>
        <Hero />
        <Marquee />
        <Rack />
        <Collection />
        <Manifesto />
        <Features />
        <Newsletter />
      </main>
      <Footer />
    </>
  );
}
