import { Intro, Nav, Hero, Marquee } from './components/Header.jsx';
import { Rack, Collection, Manifesto, Features, Newsletter, Footer } from './components/Sections.jsx';

export default function App() {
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
