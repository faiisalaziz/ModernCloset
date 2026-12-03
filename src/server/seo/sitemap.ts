// What goes in /sitemap.xml: public pages only. Products and categories use THE storefront visibility
// rule, so drafts, archived products, unlaunched products without "Coming soon" and anything in a
// hidden category never appear.
import type { MetadataRoute } from 'next';
import { db } from '@/lib/db';
import { INFO_PAGES } from '@/lib/content/pages';
import { loadShopCategories, visibleProductWhere } from '@/server/shop/visibility';

export async function buildSitemap(base: string, now = new Date()): Promise<MetadataRoute.Sitemap> {
  const categories = await loadShopCategories();
  const products = await db.product.findMany({
    where: visibleProductWhere(now, categories.map((c) => c.id)),
    select: { slug: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
    take: 45_000, // one sitemap file holds 50,000 URLs
  });
  const latest = products[0]?.updatedAt;
  return [
    { url: `${base}/`, changeFrequency: 'daily', priority: 1 },
    { url: `${base}/shop`, lastModified: latest, changeFrequency: 'daily', priority: 0.9 },
    ...categories.map((c) => ({ url: `${base}/shop/${c.slug}`, changeFrequency: 'daily' as const, priority: 0.8 })),
    ...products.map((p) => ({ url: `${base}/product/${p.slug}`, lastModified: p.updatedAt, changeFrequency: 'weekly' as const, priority: 0.7 })),
    ...INFO_PAGES.map((p) => ({ url: `${base}${p.href}`, changeFrequency: 'monthly' as const, priority: 0.3 })),
  ];
}
