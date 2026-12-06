import Link from 'next/link';
import { INFO_PAGES, type InfoPage } from '@/lib/content/pages';
import { Newsletter } from './Newsletter';
import { getSettings } from '@/server/settings';
import { getStoreMenu } from '@/server/shop/menu';

// Its own server component: shop pages import it without pulling in any home-page code.

/** How customers can pay (Razorpay). Plain text labels: no card-network logos. */
const PAYMENT_METHODS = ['UPI', 'Cards', 'Netbanking', 'Wallets'];

/** Site footer: newsletter, Shop / Help / Policies / About columns, social links, payment methods, seller details. */
export async function Footer() {
  const [s, menu] = await Promise.all([getSettings(), getStoreMenu().catch(() => [])]);
  const pages = (g: InfoPage['group']) => INFO_PAGES.filter((p) => p.group === g);
  const ig = s['social.instagram'];
  return (
    <footer className="footer">
      <Newsletter source="footer" />
      <nav className="footer__cols" aria-label="Footer">
        <div>
          <h2>Shop</h2>
          <ul>
            <li>
              <Link href="/shop">All products</Link>
            </li>
            {menu.slice(0, 6).map((c) => (
              <li key={c.slug}>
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
            <li>
              <Link href="/account">My account</Link>
            </li>
            {pages('help').map((p) => (
              <li key={p.href}>
                <Link href={p.href}>{p.title}</Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2>Policies</h2>
          <ul>
            {pages('legal').map((p) => (
              <li key={p.href}>
                <Link href={p.href}>{p.title}</Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2>About</h2>
          <ul>
            {pages('company').map((p) => (
              <li key={p.href}>
                <Link href={p.href}>{p.title}</Link>
              </li>
            ))}
          </ul>
        </div>
      </nav>

      <div className="footer__meta">
        <Link href="/" className="footer__logo" aria-label="Modern Closet home">
          MC.
        </Link>
        {ig && (
          <ul className="footer__social" aria-label="Follow us">
            <li>
              <a href={`https://www.instagram.com/${ig}/`} target="_blank" rel="noopener noreferrer" aria-label={`Instagram: @${ig} (opens in a new tab)`}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <rect x="3" y="3" width="18" height="18" rx="5" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" />
                </svg>
              </a>
            </li>
          </ul>
        )}
        <ul className="footer__pay" aria-label="Payment methods">
          <li>We accept</li>
          {PAYMENT_METHODS.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </div>

      <div className="footer__row">
        <span>
          © {new Date().getFullYear()} {s['business.name']}
          {s['business.gstin'] ? ` · GSTIN ${s['business.gstin']}` : ''}
        </span>
        {s['business.address'] && <span className="footer__addr">{s['business.address'].replace(/\s*\n\s*/g, ', ')}</span>}
        <a href="#">Back to top ↑</a>
      </div>
    </footer>
  );
}
