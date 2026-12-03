import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { clientIp, enforceLimits, LIMITS, RateLimitError } from '@/server/auth/rate-limit';
import { getShopCategories } from '@/server/shop/catalog';
import { queryCardsBySlugs } from '@/server/shop/listing';

// Public: product cards for "Recently viewed" (?slugs=a,b,c). Only visible products are returned.

const slugsSchema = z
  .string()
  .max(1200)
  .transform((s) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))])
  .pipe(z.array(z.string().regex(/^[a-z0-9-]{1,80}$/)).max(12));

export async function GET(request: NextRequest) {
  try {
    await enforceLimits(LIMITS.cardsIp(clientIp(request.headers)));
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ products: [] }, { status: 429, headers: { 'Retry-After': String(e.retryAfterSeconds) } });
    throw e;
  }
  const parsed = slugsSchema.safeParse(request.nextUrl.searchParams.get('slugs') ?? '');
  if (!parsed.success) return NextResponse.json({ products: [] }, { status: 400 });
  const categories = await getShopCategories();
  const products = await queryCardsBySlugs(
    parsed.data,
    categories.map((c) => c.id),
  );
  return NextResponse.json({ products }, { headers: { 'Cache-Control': 'private, max-age=60' } });
}
