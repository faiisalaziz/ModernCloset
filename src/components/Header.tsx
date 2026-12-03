'use client';

import Link from 'next/link';
import { useEffect, useState, type CSSProperties } from 'react';
import { Puffer, jacketColors } from './Puffer';
import { SearchBox } from './shop/SearchBox';
import { CartButton } from './cart/CartButton';
import type { HomeContent } from '@/server/content/content';

const links = [
  { href: '/shop', label: 'Shop' },
  { href: '/#about', label: 'Philosophy' },
  { href: '/#why', label: 'Why us' },
  { href: '/#join', label: 'Join' },
];

const CYCLE_MS = 4200;
const INTRO_MS = 5600;

export function Intro() {
  return (
    <div className="intro" aria-hidden="true">
      <div className="intro__word">
        <span className="intro__mask">
          <span className="intro__text">Modern Closet</span>
        </span>
        <i className="intro__dot" />
      </div>
      <div className="intro__caption">Clothing store · Since 2026</div>
    </div>
  );
}

/** `instant` skips the fade-in that waits for the landing page's intro (used on shop pages). */
export function Nav({ instant = false }: { instant?: boolean }) {
  return (
    <header className="nav" style={instant ? { animation: 'none' } : undefined}>
      <Link className="nav__logo" href="/#top" aria-label="Modern Closet home">
        MC.
      </Link>
      <nav aria-label="Main">
        <ul className="nav__links">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href}>{l.label}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="nav__actions">
        <SearchBox />
        <Link href="/account" className="nav__icon" aria-label="Your account" title="Your account">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" />
          </svg>
        </Link>
        <CartButton />
        <Link className="btn btn--light" href="/shop">
          Shop now
        </Link>
      </div>
    </header>
  );
}

function useJacketCycle() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  // The page's theme colour follows the jacket.
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', jacketColors[index]!.hex);
  }, [index]);

  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Hold the first colour until the intro has lifted.
    const delay = index === 0 ? INTRO_MS + CYCLE_MS : CYCLE_MS;
    const t = setTimeout(() => setIndex((i) => (i + 1) % jacketColors.length), delay);
    return () => clearTimeout(t);
  }, [index, paused]);

  return { index, setIndex, setPaused };
}

export function Hero({ content = null }: { content?: HomeContent['hero'] }) {
  const { index, setIndex, setPaused } = useJacketCycle();
  const current = jacketColors[index]!;
  const nextIndex = (index + 1) % jacketColors.length;
  const next = jacketColors[nextIndex]!;

  return (
    <section className="hero" id="top">
      <div className="hero__copy">
        {(!content || content.eyebrow) && (
          <div className="hero__eyebrow">
            <span className="hero__dot" />
            {content ? content.eyebrow : 'Clothing store · Since 2026'}
          </div>
        )}
        <h1 className="hero__title">
          <span className="hero__line">
            <span>{content ? content.heading1 : 'Modern'}</span>
          </span>
          {(!content || content.heading2) && (
            <span className="hero__line">
              <span>{content ? content.heading2 : 'Closet.'}</span>
            </span>
          )}
        </h1>
        {content ? (
          content.lede && <p className="hero__lede">{content.lede}</p>
        ) : (
          <p className="hero__lede">
            Clothes for the way you actually live. Clean cuts, considered fabrics and a wardrobe that works harder
            than you do.
          </p>
        )}
        <div className="hero__cta">
          {content && !content.ctaUrl.startsWith('/') ? (
            <a className="btn btn--light" href={content.ctaUrl} rel="noopener noreferrer">
              {content.ctaLabel}
            </a>
          ) : (
            <Link className="btn btn--light" href={content?.ctaUrl ?? '/shop'}>
              {content?.ctaLabel ?? 'Explore the collection'}
            </Link>
          )}
          <a className="btn btn--ghost" href="#about">
            Our philosophy
          </a>
        </div>
      </div>

      <div className="hero__stage" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
        <div className="badge">
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <defs>
              <path id="badge-circle" d="M100,100 m-76,0 a76,76 0 1,1 152,0 a76,76 0 1,1 -152,0" />
            </defs>
            <text fontSize="15" fontWeight="600" letterSpacing="3.2" fill="currentColor">
              <textPath href="#badge-circle">NEW DROP · PUFFER JACKET · SINCE 2026 ·</textPath>
            </text>
          </svg>
          <b>MC</b>
        </div>

        {/* Re-keyed on every change so the new colour rises in from the corner. */}
        <div className="hero__jacket" key={`jacket-${index}`}>
          <Puffer />
        </div>

        <p className="hero__caption" aria-live="polite">
          Puffer jacket · <b>{current.name}</b>
        </p>

        <ul className="hero__swatches" aria-label="Jacket colours">
          {jacketColors.map((c, i) => (
            <li key={c.name}>
              <button
                type="button"
                style={{ '--sw': c.hex } as CSSProperties}
                aria-label={c.name}
                aria-pressed={i === index}
                onClick={() => setIndex(i)}
              />
            </li>
          ))}
        </ul>

        <button
          type="button"
          className="hero__next"
          onClick={() => setIndex(nextIndex)}
          aria-label={`Show ${next.name} jacket`}
        >
          <Puffer color={next.hex} key={`next-${nextIndex}`} />
          <span>{next.name}</span>
        </button>
      </div>
    </section>
  );
}

const marqueeWords = ['New arrivals', 'Made to mix', 'Wear it your way', 'Since 2026'];

export function Marquee() {
  // Rendered twice so the -50% slide loops seamlessly.
  const run = [...marqueeWords, ...marqueeWords];
  return (
    <div className="marquee" aria-hidden="true">
      <div className="marquee__track">
        {run.map((w, i) => (
          <span key={i} style={{ display: 'contents' }}>
            <span>{w}</span>
            <i>✦</i>
          </span>
        ))}
      </div>
    </div>
  );
}
