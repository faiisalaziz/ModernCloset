import { useState } from 'react';
import { Puffer } from './Puffer.jsx';
// Real clothing photography (Unsplash licence), bundled so the site works offline.
import rackBomber from '../assets/photos/rack-bomber.jpg';
import rackShirt from '../assets/photos/rack-shirt.jpg';
import rackJeans from '../assets/photos/rack-jeans.jpg';
import rackHoodie from '../assets/photos/rack-hoodie.jpg';
import rackTee from '../assets/photos/rack-tee.jpg';
import tileTees from '../assets/photos/tile-tees.jpg';
import tileTrousers from '../assets/photos/tile-trousers.jpg';
import tileEssentials from '../assets/photos/tile-essentials.jpg';

function SectionHead({ title, children }) {
  const [first, second] = title;
  return (
    <div className="section-head">
      <h2>
        {first}
        <br />
        {second}
      </h2>
      <p>{children}</p>
    </div>
  );
}

const rackItems = [
  { src: rackBomber, label: 'Bomber jacket', alt: 'Rust bomber jacket on a hanger' },
  { src: rackShirt, label: 'Shirt', alt: 'White shirt on a wooden hanger' },
  { src: rackJeans, label: 'Jeans', alt: 'Light blue jeans on a wooden hanger' },
  { src: rackHoodie, label: 'Hoodie', alt: 'Grey hoodie hanging on a door' },
  { src: rackTee, label: 'Tee', alt: 'Grey crew-neck tee on a clothes rail' },
];

function Hook() {
  return (
    <svg className="rack__hook" viewBox="0 0 34 34" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <path d="M17 34 V20 Q17 14 22 12 Q27 10 27 6 Q27 2 22 2 Q18 2 17 5" />
    </svg>
  );
}

export function Rack() {
  return (
    <section className="section" id="rail">
      <SectionHead title={['Fresh off', 'the rail']}>
        Jackets, shirts and jeans, swaying in the breeze. Hover any piece to give it a push.
      </SectionHead>
      <div className="rack">
        <div className="rack__rod" />
        <div className="rack__items">
          {rackItems.map((item, k) => (
            <div className="rack__item" key={item.label}>
              <div className="rack__hang" style={{ '--k': k }}>
                <Hook />
                <img className="rack__photo" src={item.src} alt={item.alt} loading="lazy" />
              </div>
              <div className="rack__label">
                {item.label}
                <small>Shop →</small>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// Outerwear shows the hero puffer in the live site colour.
const collection = [
  { n: '01', title: 'Tees & tops', src: tileTees, alt: 'Black tees on hangers', tone: 'sand' },
  { n: '02', title: 'Outerwear', puffer: true, tone: 'accent' },
  { n: '03', title: 'Trousers', src: tileTrousers, alt: 'A row of jeans on a rail', tone: 'ink' },
  { n: '04', title: 'Essentials', src: tileEssentials, alt: 'Knit sweater on a brass hanger', tone: 'stone' },
];

export function Collection() {
  return (
    <section className="section" id="shop">
      <SectionHead title={['The', 'collection']}>Four pillars of the modern wardrobe, every piece in motion.</SectionHead>
      <div className="grid">
        {collection.map((c) => (
          <a key={c.n} className={`tile tile--${c.tone}`} href="#join">
            <span className="tile__num">{c.n}</span>
            <div className="tile__media">
              {c.puffer ? <Puffer /> : <img src={c.src} alt={c.alt} loading="lazy" />}
            </div>
            <div>
              <h3>{c.title}</h3>
              <div className="tile__meta">
                <span>Shop →</span>
                <span className="tile__arrow" aria-hidden="true">
                  →
                </span>
              </div>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}

export function Manifesto() {
  return (
    <section className="section manifesto" id="about">
      <h2>
        Fashion should feel <em>effortless</em>, look <em>intentional</em> and never go out of style.
      </h2>
      <p>
        Modern Closet is a clothing store built in 2026 for people who dress with purpose: fewer, better pieces that
        mix, match and last.
      </p>
    </section>
  );
}

const features = [
  { title: 'Considered cuts', body: 'Silhouettes designed to sit right on every day of the week.' },
  { title: 'Mix & match', body: 'A palette built so every piece plays well with the rest.' },
  { title: 'Made to last', body: 'Quality fabrics chosen to outlive the trend cycle.' },
  { title: 'New drops', body: 'Fresh arrivals, released in small, intentional batches.' },
];

export function Features() {
  return (
    <section id="why" aria-label="Why Modern Closet">
      <div className="features">
        {features.map((f, i) => (
          <div className="feature" key={f.title}>
            <span>{String(i + 1).padStart(2, '0')}</span>
            <h4>{f.title}</h4>
            <p>{f.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Newsletter() {
  const [joined, setJoined] = useState(false);

  function handleSubmit(e) {
    e.preventDefault();
    // TODO: wire to your mailing-list provider.
    setJoined(true);
  }

  return (
    <section className="section newsletter" id="join">
      <h2>Get first access to every drop.</h2>
      {joined ? (
        <p className="newsletter__thanks" role="status">
          You're on the list.
        </p>
      ) : (
        <form className="newsletter__form" onSubmit={handleSubmit}>
          <label htmlFor="email" className="visually-hidden">
            Email address
          </label>
          <input id="email" type="email" name="email" required placeholder="Your email" />
          <button className="btn btn--light" type="submit">
            Join the list
          </button>
        </form>
      )}
    </section>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <p className="footer__big" aria-hidden="true">
        MC.
      </p>
      <div className="footer__row">
        <span>© 2026 Modern Closet · Clothing store</span>
        <span>Instagram · [YOUR HANDLE]</span>
        <span>Photos: Unsplash</span>
        <a href="#top">Back to top ↑</a>
      </div>
    </footer>
  );
}
