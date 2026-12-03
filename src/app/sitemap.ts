import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site';
import { buildSitemap } from '@/server/seo/sitemap';

// /sitemap.xml. Built on request (it reads the catalogue, so it can't be made at build time).
export const dynamic = 'force-dynamic';

export default function sitemap(): Promise<MetadataRoute.Sitemap> {
  return buildSitemap(siteUrl());
}
