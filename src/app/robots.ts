import type { MetadataRoute } from 'next';
import { indexingAllowed, robotsRules } from '@/lib/seo';
import { siteUrl } from '@/lib/site';

// /robots.txt. Blocks everything unless this deploy may be indexed (ALLOW_INDEXING=true in production).
export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  return robotsRules(indexingAllowed(), siteUrl());
}
