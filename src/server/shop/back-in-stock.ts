import { z } from 'zod';
import { db } from '@/lib/db';
import { freeUnits } from '@/lib/catalog/availability';
import { enforceLimits, LIMITS, RateLimitError } from '@/server/auth/rate-limit';
import { loadShopCategories, visibleProductWhere } from './visibility';

export const backInStockSchema = z.object({
  variantId: z.string().trim().min(1).max(40),
  email: z.string().trim().toLowerCase().email({ error: 'Enter a valid email address.' }).max(254),
});

export type BackInStockResult = { ok: true; message: string } | { ok: false; error: string };

const SAVED = 'Done. We’ll email you as soon as this size is back.';

/**
 * Saves a "notify me" request for a sold-out size of a visible product.
 * Asking twice is fine (one request per size and email); an old, already-sent request is re-armed.
 */
export async function requestBackInStock(raw: Record<string, unknown>, ctx: { ip: string; userId?: string | null }): Promise<BackInStockResult> {
  const parsed = backInStockSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.find((i) => i.path[0] === 'email')?.message ?? 'Choose a size first.' };
  const { variantId, email } = parsed.data;

  try {
    await enforceLimits(LIMITS.stockAlertIp(ctx.ip), LIMITS.stockAlertEmail(email));
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, error: e.message };
    throw e;
  }

  const categories = await loadShopCategories();
  const variant = await db.productVariant.findFirst({
    where: { id: variantId, isActive: true, product: visibleProductWhere(new Date(), categories.map((c) => c.id)) },
    select: { id: true, stock: true, reservedStock: true, product: { select: { launchAt: true } } },
  });
  if (!variant) return { ok: false, error: 'This size is no longer available.' };
  // Coming soon: anyone may ask to hear when it drops; otherwise only for sold-out sizes.
  const unlaunched = !!variant.product.launchAt && variant.product.launchAt > new Date();
  if (!unlaunched && freeUnits(variant) > 0) return { ok: false, error: 'Good news: this size is in stock now.' };

  await db.backInStockRequest.upsert({
    where: { variantId_email: { variantId, email } },
    create: { variantId, email, userId: ctx.userId ?? null },
    update: { notifiedAt: null, ...(ctx.userId ? { userId: ctx.userId } : {}) },
  });
  return { ok: true, message: SAVED };
}
