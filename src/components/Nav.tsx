import Link from 'next/link';
import { CartButton } from './cart/CartButton';
import { SearchBox } from './shop/SearchBox';

// Site header. A server component: only the search box and the bag are interactive (client) parts,
// so shop pages don't download the landing hero's code.

const links = [
  { href: '/shop', label: 'Shop' },
  { href: '/#about', label: 'Philosophy' },
  { href: '/#why', label: 'Why us' },
  { href: '/#join', label: 'Join' },
];

/** `instant` skips the fade-in that waits for the landing page's intro (used on shop pages). */
export function Nav({ instant = false }: { instant?: boolean }) {
  return (
    <header className="nav" style={instant ? { animation: 'none' } : undefined}>
      <Link className="nav__logo" href="/#top">
        MC.<span className="visually-hidden"> Modern Closet home</span>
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
