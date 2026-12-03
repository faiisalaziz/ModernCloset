// Search-engine rules in one place: whether this deploy may be indexed, robots.txt, and which listing
// URLs are indexable. Pure functions (tested); the app files (robots.ts, layout, shop pages) only call them.
import type { MetadataRoute } from 'next';

type Env = Record<string, string | undefined>;

/**
 * Indexing is opt-in: only when ALLOW_INDEXING=true, and never on a Vercel preview/development deploy
 * (previews inherit production env vars, so the flag alone isn't enough).
 */
export function indexingAllowed(env: Env = process.env): boolean {
  if (env.ALLOW_INDEXING !== 'true') return false;
  if (env.VERCEL_ENV && env.VERCEL_ENV !== 'production') return false;
  return true;
}

/** Private or per-shopper pages: never crawled. (Pages also send noindex themselves.) */
export const DISALLOWED_PATHS = ['/admin', '/api/', '/account', '/cart', '/checkout', '/order/', '/track', '/search', '/login', '/signup', '/forgot-password', '/reset-password', '/verify-email'];

export function robotsRules(allowed: boolean, base: string): MetadataRoute.Robots {
  if (!allowed) return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: DISALLOWED_PATHS }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}

/**
 * Shop and category listings: the plain page is indexable; any filter, sort or page parameter makes a
 * duplicate view, so it is noindex (links still followed) and its canonical points at the plain page.
 */
export function listingRobots(raw: Record<string, string | string[] | undefined>): { index: boolean; follow: boolean } | undefined {
  const hasParams = Object.values(raw).some((v) => (Array.isArray(v) ? v.some(Boolean) : Boolean(v)));
  return hasParams ? { index: false, follow: true } : undefined;
}
