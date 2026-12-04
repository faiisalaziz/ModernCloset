import Link from 'next/link';
import { INFO_PAGES, type InfoPage } from '@/lib/content/pages';
import { getSettings } from '@/server/settings';
import { loadShopCategories } from '@/server/shop/visibility';

// Its own file (not in Sections.tsx): shop pages import it, and Sections.tsx also re-exports the landing
// page's client components, which would otherwise be shipped to every shop page.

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
