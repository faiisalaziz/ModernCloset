import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { clientIp, enforceLimits, LIMITS, RateLimitError } from '@/server/auth/rate-limit';
import { formatINR } from '@/lib/money';
import { getShopCategories, getSuggestions } from '@/server/shop/catalog';

// Header search suggestions. Public: returns only visible products (published, launched,
// active category), and only what a product card already shows.

const querySchema = z.object({ q: z.string().trim().min(2).max(80) });

export async function GET(request: NextRequest) {
  try {
    await enforceLimits(LIMITS.suggestIp(clientIp(request.headers)));
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ suggestions: [] }, { status: 429, headers: { 'Retry-After': String(e.retryAfterSeconds) } });
    throw e;
  }
  const parsed = querySchema.safeParse({ q: request.nextUrl.searchParams.get('q') ?? '' });
  if (!parsed.success) return NextResponse.json({ suggestions: [] }, { status: 400 });

  const categories = await getShopCategories();
  const suggestions = await getSuggestions(
    parsed.data.q,
    categories.map((c) => c.id),
  );
  return NextResponse.json(
    {
      suggestions: suggestions.map((s) => ({
        name: s.name,
        href: `/product/${s.slug}`,
        price: formatINR(s.price),
        image: s.image,
      })),
    },
    { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300' } },
  );
}
