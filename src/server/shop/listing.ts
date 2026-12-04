import { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { PAGE_SIZE, searchWords, sortSizes, type ShopQuery, type ShopTag } from '@/lib/shop/query';
import { averageRating } from '@/lib/reviews/rules';
import { visibleProductWhere } from './visibility';

// Shop listing and search. One SQL query finds the matching products, their price and the total;
// a second Prisma query loads what the cards show (images, colours, stock).

/** A word must be at least this similar (pg_trgm word_similarity, 0..1) to match. "jaket" vs "jacket" ≈ 0.67. */
export const SEARCH_THRESHOLD = 0.3;

export type ListingArgs = {
  query: ShopQuery;
  /** Visible categories to search in: the whole visible tree, or one category's subtree. */
  categoryIds: string[];
  now: Date;
  limit: number;
  offset?: number;
};

/**
 * Builds the listing query. A product matches when ONE active variant matches size, colour, price
 * and stock together, so "M in Navy" never shows a product that only has M in Black.
 * The price shown on the card is the cheapest matching variant (and that variant's MRP).
 */
export function buildListingSql({ query, categoryIds, now, limit, offset = 0 }: ListingArgs): Prisma.Sql {
  const variantConds: Prisma.Sql[] = [Prisma.sql`v."isActive"`];
  if (query.sizes.length) variantConds.push(Prisma.sql`v.size = ANY(${query.sizes}::text[])`);
  if (query.colors.length) variantConds.push(Prisma.sql`lower(col.name) = ANY(${query.colors}::text[])`);
  if (query.min !== null) variantConds.push(Prisma.sql`v.price >= ${query.min}`);
  if (query.max !== null) variantConds.push(Prisma.sql`v.price <= ${query.max}`);
  if (query.inStock) variantConds.push(Prisma.sql`v.stock - v."reservedStock" > 0`);

  const productConds: Prisma.Sql[] = [
    Prisma.sql`p.status = 'PUBLISHED'`,
    // Launched, or shown before launch as "Coming soon" (it can't be bought until then).
    Prisma.sql`(p."launchAt" IS NULL OR p."launchAt" <= ${now} OR p."showBeforeLaunch")`,
    Prisma.sql`p."categoryId" = ANY(${categoryIds}::text[])`,
  ];
  if (query.tags.length) productConds.push(Prisma.sql`p.tags && ${query.tags as ShopTag[]}::text[]::"ProductTag"[]`);

  const words = searchWords(query.q);
  const searching = words.length > 0;

  // Search scores only shoppable products (same rules as the listing), and builds each product's colour
  // names in one grouped pass instead of one lookup per product (EXPLAIN: ~4x faster at 5,000 products).
  const search = searching
    ? Prisma.sql`,
      product_colors AS (
        SELECT v."productId" AS id, string_agg(DISTINCT col.name, ' ') AS names
        FROM "ProductVariant" v JOIN "Color" col ON col.id = v."colorId"
        WHERE v."isActive"
        GROUP BY v."productId"
      ),
      search AS (
        SELECT p.id, (${Prisma.join(
          words.map(
            (w) => Prisma.sql`word_similarity(${w}, lower(p.name)) * 2 + word_similarity(${w}, d.doc)`,
          ),
          ' + ',
        )}) + CASE WHEN position(${query.q.toLowerCase()} in lower(p.name)) > 0 THEN 3 ELSE 0 END AS score
        FROM "Product" p
        JOIN "Category" c ON c.id = p."categoryId"
        LEFT JOIN "Category" pc ON pc.id = c."parentId"
        LEFT JOIN product_colors pcol ON pcol.id = p.id
        CROSS JOIN LATERAL (
          SELECT lower(p.name || ' ' || c.name || ' ' || coalesce(pc.name, '') || ' ' || coalesce(pcol.names, '')) AS doc
        ) d
        WHERE ${Prisma.join(productConds, ' AND ')} AND ${Prisma.join(
          words.map((w) => Prisma.sql`(word_similarity(${w}, d.doc) >= ${SEARCH_THRESHOLD} OR position(${w} in d.doc) > 0)`),
          ' AND ',
        )}
      )`
    : Prisma.empty;

  const order =
    query.sort === 'price_asc'
      ? Prisma.sql`min_price ASC, released DESC, id`
      : query.sort === 'price_desc'
        ? Prisma.sql`min_price DESC, released DESC, id`
        : query.sort === 'relevance' && searching
          ? Prisma.sql`score DESC, released DESC, id`
          : Prisma.sql`released DESC, id`;

  return Prisma.sql`
    WITH base AS (SELECT 1)${search},
    matches AS (
      SELECT p.id,
             MIN(v.price)::int AS min_price,
             ((array_agg(v.mrp ORDER BY v.price, v.mrp DESC))[1])::int AS mrp,
             COALESCE(p."launchAt", p."createdAt") AS released,
             ${searching ? Prisma.sql`MAX(s.score)::float8` : Prisma.sql`0::float8`} AS score
      FROM "Product" p
      JOIN "ProductVariant" v ON v."productId" = p.id
      JOIN "Color" col ON col.id = v."colorId"
      ${searching ? Prisma.sql`JOIN search s ON s.id = p.id` : Prisma.empty}
      WHERE ${Prisma.join(productConds, ' AND ')} AND ${Prisma.join(variantConds, ' AND ')}
      GROUP BY p.id
    )
    SELECT id, min_price, mrp, score, (count(*) OVER ())::int AS total
    FROM matches
    ORDER BY ${order}
    LIMIT ${limit} OFFSET ${offset}`;
}

export type ProductCardData = {
  id: string;
  name: string;
  slug: string;
  price: number;
  mrp: number;
  tags: ShopTag[];
  colors: { name: string; hex: string }[];
  soldOut: boolean;
  images: { url: string; alt: string; width: number | null; height: number | null }[];
  /** Approved reviews (average to one decimal; null without reviews). */
  ratingCount: number;
  ratingAverage: number | null;
  /** Set while the product is "Coming soon" (ISO launch time). */
  comingSoonAt: string | null;
};

export type ShopListing = { products: ProductCardData[]; total: number; shown: number; hasMore: boolean };

/** Products for a listing page ("Load more" shows pages 1..page together). */
export async function queryShopListing(args: Omit<ListingArgs, 'limit' | 'offset' | 'now'> & { limit?: number }): Promise<ShopListing> {
  const now = new Date();
  if (args.categoryIds.length === 0) return { products: [], total: 0, shown: 0, hasMore: false };
  const limit = args.limit ?? args.query.page * PAGE_SIZE;
  const rows = await db.$queryRaw<{ id: string; min_price: number; mrp: number; score: number; total: number }[]>(
    buildListingSql({ ...args, now, limit }),
  );
  const total = rows[0]?.total ?? 0;
  const products = await loadCards(
    rows.map((r) => ({ id: r.id, price: r.min_price, mrp: r.mrp })),
    now,
    args.categoryIds,
  );
  return { products, total, shown: products.length, hasMore: total > rows.length };
}

/** Loads card details, keeping the given order. Visibility is checked again here. */
export async function loadCards(picked: { id: string; price: number; mrp: number }[], now: Date, categoryIds: string[]): Promise<ProductCardData[]> {
  if (picked.length === 0) return [];
  const products = await db.product.findMany({
    where: { id: { in: picked.map((p) => p.id) }, ...visibleProductWhere(now, categoryIds) },
    select: {
      id: true,
      name: true,
      slug: true,
      tags: true,
      launchAt: true,
      ratingCount: true,
      ratingSum: true,
      images: { orderBy: { position: 'asc' }, take: 2, select: { url: true, alt: true, width: true, height: true } },
      variants: {
        where: { isActive: true },
        select: { stock: true, reservedStock: true, color: { select: { name: true, hex: true } } },
      },
    },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  return picked.flatMap(({ id, price, mrp }) => {
    const p = byId.get(id);
    if (!p) return [];
    const colors = new Map<string, { name: string; hex: string }>();
    for (const v of p.variants) colors.set(v.color.name, v.color);
    return [
      {
        id: p.id,
        name: p.name,
        slug: p.slug,
        price,
        mrp,
        tags: p.tags,
        colors: [...colors.values()],
        soldOut: p.variants.every((v) => v.stock - v.reservedStock <= 0),
        images: p.images.map((i) => ({ url: i.url, alt: i.alt ?? p.name, width: i.width, height: i.height })),
        ratingCount: p.ratingCount,
        ratingAverage: averageRating(p.ratingSum, p.ratingCount),
        comingSoonAt: p.launchAt && p.launchAt > now ? p.launchAt.toISOString() : null,
      },
    ];
  });
}

export type ShopFacets = { sizes: string[]; colors: { name: string; hex: string }[] };

/** Sizes and colours on sale in these categories (for the filter options). */
export async function queryShopFacets(categoryIds: string[]): Promise<ShopFacets> {
  if (categoryIds.length === 0) return { sizes: [], colors: [] };
  const variants = await db.productVariant.findMany({
    where: { isActive: true, product: visibleProductWhere(new Date(), categoryIds) },
    select: { size: true, color: { select: { name: true, hex: true } } },
    distinct: ['size', 'colorId'],
  });
  const colors = new Map<string, { name: string; hex: string }>();
  for (const v of variants) colors.set(v.color.name, v.color);
  return {
    sizes: sortSizes(variants.map((v) => v.size)),
    colors: [...colors.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export type Suggestion = { name: string; slug: string; price: number; image: string | null };

/** Up to 6 best matches for the header search box. */
export async function querySuggestions(q: string, categoryIds: string[]): Promise<Suggestion[]> {
  if (searchWords(q).length === 0) return [];
  const { products } = await queryShopListing({
    query: { q, category: null, sizes: [], colors: [], min: null, max: null, tags: [], inStock: false, sort: 'relevance', page: 1 },
    categoryIds,
    limit: 6,
  });
  return products.map((p) => ({ name: p.name, slug: p.slug, price: p.price, image: p.images[0]?.url ?? null }));
}

/** Cards for the given slugs, in that order, skipping anything not visible (for "Recently viewed"). */
export async function queryCardsBySlugs(slugs: string[], categoryIds: string[]): Promise<ProductCardData[]> {
  if (slugs.length === 0 || categoryIds.length === 0) return [];
  const now = new Date();
  const products = await db.product.findMany({
    where: { slug: { in: slugs }, ...visibleProductWhere(now, categoryIds) },
    select: { id: true, slug: true, variants: { where: { isActive: true }, select: { price: true, mrp: true } } },
  });
  const bySlug = new Map(products.map((p) => [p.slug, p]));
  const picked = slugs.flatMap((s) => {
    const p = bySlug.get(s);
    if (!p || p.variants.length === 0) return [];
    const cheapest = p.variants.reduce((a, b) => (b.price < a.price || (b.price === a.price && b.mrp > a.mrp) ? b : a));
    return [{ id: p.id, price: cheapest.price, mrp: cheapest.mrp }];
  });
  return loadCards(picked, now, categoryIds);
}
