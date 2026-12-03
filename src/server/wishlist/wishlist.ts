// Wishlists of logged-in customers (guests keep theirs in the browser and merge it on login).
// Every query is scoped to the customer's own userId; only products visible in the shop can be added.

import { z } from 'zod';
import { db } from '@/lib/db';
import { getShopCategories } from '@/server/shop/catalog';
import { loadCards, type ProductCardData } from '@/server/shop/listing';
import { visibleProductWhere } from '@/server/shop/visibility';

export const MAX_WISHLIST = 100;
export const productIdSchema = z.string().trim().min(1).max(40).regex(/^[a-z0-9]+$/i);
export const addSchema = z.strictObject({ productId: productIdSchema });
export const mergeSchema = z.strictObject({ productIds: z.array(productIdSchema).max(MAX_WISHLIST) });

export type WishlistResult = { ok: true; ids: string[] } | { ok: false; status: number; error: string; ids?: string[] };

async function visibleIds(ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const categories = await getShopCategories();
  const rows = await db.product.findMany({ where: { id: { in: ids }, ...visibleProductWhere(new Date(), categories.map((c) => c.id)) }, select: { id: true } });
  return rows.map((r) => r.id);
}

/** The customer's saved product ids, newest first, leaving out anything no longer in the shop. */
export async function wishlistIds(userId: string): Promise<string[]> {
  const rows = await db.wishlistItem.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, select: { productId: true } });
  const visible = new Set(await visibleIds(rows.map((r) => r.productId)));
  return rows.map((r) => r.productId).filter((id) => visible.has(id));
}

export async function addToWishlist(userId: string, raw: unknown): Promise<WishlistResult> {
  const p = addSchema.safeParse(raw);
  if (!p.success) return { ok: false, status: 400, error: 'Invalid request.' };
  if (!(await visibleIds([p.data.productId])).length) return { ok: false, status: 404, error: 'This product isn’t available.' };
  if ((await db.wishlistItem.count({ where: { userId } })) >= MAX_WISHLIST) return { ok: false, status: 409, error: `Your wishlist is full (${MAX_WISHLIST} items). Remove something first.` };
  await db.wishlistItem.upsert({ where: { userId_productId: { userId, productId: p.data.productId } }, create: { userId, productId: p.data.productId }, update: {} });
  return { ok: true, ids: await wishlistIds(userId) };
}

export async function removeFromWishlist(userId: string, productId: string): Promise<WishlistResult> {
  const p = productIdSchema.safeParse(productId);
  if (!p.success) return { ok: false, status: 400, error: 'Invalid request.' };
  await db.wishlistItem.deleteMany({ where: { userId, productId: p.data } }); // only ever this customer's row
  return { ok: true, ids: await wishlistIds(userId) };
}

/** Adds a guest's browser wishlist to the account (no duplicates, visible products only, up to the limit). */
export async function mergeWishlist(userId: string, raw: unknown): Promise<WishlistResult> {
  const p = mergeSchema.safeParse(raw);
  if (!p.success) return { ok: false, status: 400, error: 'Invalid request.' };
  const wanted = await visibleIds([...new Set(p.data.productIds)]);
  const have = await db.wishlistItem.count({ where: { userId } });
  const room = Math.max(0, MAX_WISHLIST - have);
  if (wanted.length && room) {
    await db.wishlistItem.createMany({ data: wanted.slice(0, room).map((productId) => ({ userId, productId })), skipDuplicates: true });
  }
  return { ok: true, ids: await wishlistIds(userId) };
}

/** Cards for /account/wishlist (newest first). */
export async function wishlistCards(userId: string): Promise<ProductCardData[]> {
  const ids = await wishlistIds(userId);
  if (!ids.length) return [];
  const categories = await getShopCategories();
  const products = await db.product.findMany({ where: { id: { in: ids } }, select: { id: true, variants: { where: { isActive: true }, select: { price: true, mrp: true } } } });
  const byId = new Map(products.map((p) => [p.id, p]));
  const picked = ids.flatMap((id) => {
    const p = byId.get(id);
    if (!p || !p.variants.length) return [];
    const cheapest = p.variants.reduce((a, b) => (b.price < a.price || (b.price === a.price && b.mrp > a.mrp) ? b : a));
    return [{ id, price: cheapest.price, mrp: cheapest.mrp }];
  });
  return loadCards(picked, new Date(), categories.map((c) => c.id));
}
