/* eslint-disable @next/next/no-img-element -- photos keep the landing page's plain <img> styling */
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import type { StaticImageData } from 'next/image';
import { Puffer } from './Puffer';
import { INFO_PAGES, type InfoPage } from '@/lib/content/pages';
import { getSettings } from '@/server/settings';
import { loadShopCategories } from '@/server/shop/visibility';
// Real clothing photography (Unsplash licence), bundled so the site works offline.
import rackBomber from '../assets/photos/rack-bomber.jpg';
import rackShirt from '../assets/photos/rack-shirt.jpg';
import rackJeans from '../assets/photos/rack-jeans.jpg';
import rackHoodie from '../assets/photos/rack-hoodie.jpg';
import rackTee from '../assets/photos/rack-tee.jpg';
import tileTees from '../assets/photos/tile-tees.jpg';
import tileTrousers from '../assets/photos/tile-trousers.jpg';
import tileEssentials from '../assets/photos/tile-essentials.jpg';

export { Newsletter } from './Newsletter';

function SectionHead({ title, children }: { title: [string, string]; children: ReactNode }) {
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

const rackItems: { src: StaticImageData; label: string; alt: string; href: string }[] = [
  { src: rackBomber, label: 'Bomber jacket', alt: 'Rust bomber jacket on a hanger', href: '/shop/jackets' },
  { src: rackShirt, label: 'Shirt', alt: 'White shirt on a wooden hanger', href: '/shop/shirts' },
  { src: rackJeans, label: 'Jeans', alt: 'Light blue jeans on a wooden hanger', href: '/shop/bottoms' },
  { src: rackHoodie, label: 'Hoodie', alt: 'Grey hoodie hanging on a door', href: '/search?q=hoodie' },
  { src: rackTee, label: 'Tee', alt: 'Grey crew-neck tee on a clothes rail', href: '/shop/tees' },
];

function Hook() {
  return (
    <svg
      className="rack__hook"
      viewBox="0 0 34 34"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      aria-hidden="true"
    >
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
              <div className="rack__hang" style={{ '--k': k } as CSSProperties}>
                <Hook />
                <img className="rack__photo" src={item.src.src} alt={item.alt} loading="lazy" />
              </div>
              <Link className="rack__label" href={item.href}>
                {item.label}
                <small>Shop →</small>
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// Outerwear shows the hero puffer in the live site colour.
type Tile = { n: string; title: string; tone: string; href: string } & (
  | { puffer: true }
  | { puffer?: false; src: StaticImageData; alt: string }
);

const collection: Tile[] = [
  { n: '01', title: 'Tees & tops', src: tileTees, alt: 'Black tees on hangers', tone: 'sand', href: '/shop/tees' },
  { n: '02', title: 'Outerwear', puffer: true, tone: 'accent', href: '/shop/jackets' },
  { n: '03', title: 'Trousers', src: tileTrousers, alt: 'A row of jeans on a rail', tone: 'ink', href: '/shop/bottoms' },
  { n: '04', title: 'Essentials', src: tileEssentials, alt: 'Knit sweater on a brass hanger', tone: 'stone', href: '/shop/accessories' },
];

type CmsTile = { id: string; title: string; linkUrl: string; imageUrl: string | null; imageAlt: string | null; usePuffer: boolean; tone: 'SAND' | 'ACCENT' | 'INK' | 'STONE' };

/** Tiles from Admin › Homepage, in the same shape as the built-in ones. */
function fromCms(tiles: CmsTile[]): Tile[] {
  return tiles.map((t, i) => {
    const base = { n: String(i + 1).padStart(2, '0'), title: t.title, tone: t.tone.toLowerCase(), href: t.linkUrl };
    return t.usePuffer || !t.imageUrl ? { ...base, puffer: true as const } : { ...base, src: { src: t.imageUrl } as StaticImageData, alt: t.imageAlt ?? t.title };
  });
}

export function Collection({ tiles = [] }: { tiles?: CmsTile[] }) {
  const shown = tiles.length ? fromCms(tiles) : collection;
  return (
    <section className="section" id="shop">
      <SectionHead title={['The', 'collection']}>Four pillars of the modern wardrobe, every piece in motion.</SectionHead>
      <div className="grid">
        {shown.map((c) => (
          <Link key={c.n} className={`tile tile--${c.tone}`} href={c.href}>
            <span className="tile__num">{c.n}</span>
            <div className="tile__media">
              {c.puffer ? <Puffer /> : <img src={c.src.src} alt={c.alt} loading="lazy" />}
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
          </Link>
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

/** Site footer: link columns (shop, help, company, legal), seller details, then the original big "MC." row. */
export async function Footer() {
  const [s, categories] = await Promise.all([getSettings(), loadShopCategories().catch(() => [])]);
  const top = categories.filter((c) => c.parentId === null).slice(0, 6);
  const pages = (g: InfoPage['group']) => INFO_PAGES.filter((p) => p.group === g);
  const ig = s['social.instagram'];
  return (
    <footer className="footer">
      <nav className="footer__cols" aria-label="Footer">
        <div>
          <h2>Shop</h2>
          <ul>
            <li>
              <Link href="/shop">All products</Link>
            </li>
            {top.map((c) => (
              <li key={c.id}>
                <Link href={`/shop/${c.slug}`}>{c.name}</Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2>Help</h2>
          <ul>
            <li>
              <Link href="/track">Track an order</Link>
            </li>
            {pages('help').map((p) => (
              <li key={p.href}>
                <Link href={p.href}>{p.title}</Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2>Company</h2>
          <ul>
            {pages('company').map((p) => (
              <li key={p.href}>
                <Link href={p.href}>{p.title}</Link>
              </li>
            ))}
            {ig && (
              <li>
                <a href={`https://www.instagram.com/${ig}/`} target="_blank" rel="noopener noreferrer">
                  Instagram · @{ig}
                </a>
              </li>
            )}
          </ul>
        </div>
        <div>
          <h2>Legal</h2>
          <ul>
            {pages('legal').map((p) => (
              <li key={p.href}>
                <Link href={p.href}>{p.title}</Link>
              </li>
            ))}
          </ul>
        </div>
      </nav>
      <p className="footer__big" aria-hidden="true">
        MC.
      </p>
      <div className="footer__row">
        <span>
          © 2026 {s['business.name']}
          {s['business.gstin'] ? ` · GSTIN ${s['business.gstin']}` : ''}
        </span>
        {s['business.address'] && <span className="footer__addr">{s['business.address'].replace(/\s*\n\s*/g, ', ')}</span>}
        <span>Photos: Unsplash</span>
        <Link href="/#top">Back to top ↑</Link>
      </div>
    </footer>
  );
}
