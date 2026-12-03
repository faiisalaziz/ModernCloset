import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';

// THE rule for what shoppers can see. Every storefront query (pages, search, suggestions) goes through it:
// - the product is PUBLISHED (never DRAFT or ARCHIVED),
// - its launchAt is empty or has passed,
// - its category and every parent category are active.

export type ShopCategory = {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  sortOrder: number;
  depth: number;
  /** Root first, this category last. */
  path: { name: string; slug: string }[];
};

/** Active categories whose parents are all active too, in tree order. */
export async function loadShopCategories(): Promise<ShopCategory[]> {
  const all = await db.category.findMany({
    select: { id: true, name: true, slug: true, parentId: true, sortOrder: true, isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });
  const byId = new Map(all.map((c) => [c.id, c]));

  const visible = new Map<string, ShopCategory>();
  for (const c of all) {
    const chain: typeof all = [];
    let cur: (typeof all)[number] | undefined = c;
    let ok = true;
    while (cur) {
      if (!cur.isActive || chain.includes(cur) || chain.length > 5) {
        ok = false;
        break;
      }
      chain.unshift(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      if (chain[0]!.parentId && !cur) ok = false; // parent missing
    }
    if (!ok) continue;
    visible.set(c.id, {
      id: c.id,
      name: c.name,
      slug: c.slug,
      parentId: c.parentId,
      sortOrder: c.sortOrder,
      depth: chain.length,
      path: chain.map((x) => ({ name: x.name, slug: x.slug })),
    });
  }

  // Tree order: parent followed by its children.
  const out: ShopCategory[] = [];
  const walk = (parentId: string | null) => {
    for (const c of visible.values()) {
      if (c.parentId !== parentId) continue;
      out.push(c);
      walk(c.id);
    }
  };
  walk(null);
  return out;
}

/** A category and all its subcategories. */
export function subtreeIds(categories: ShopCategory[], rootId: string): string[] {
  const ids = [rootId];
  for (let i = 0; i < ids.length; i++) for (const c of categories) if (c.parentId === ids[i]) ids.push(c.id);
  return ids;
}

/** Prisma filter for visible products (for queries that don't need the SQL listing). */
export function visibleProductWhere(now: Date, visibleCategoryIds: string[]): Prisma.ProductWhereInput {
  return {
    status: 'PUBLISHED',
    // Launched, or shown before launch as "Coming soon" (never purchasable until launchAt: see isPurchasable).
    OR: [{ launchAt: null }, { launchAt: { lte: now } }, { showBeforeLaunch: true }],
    categoryId: { in: visibleCategoryIds },
  };
}
