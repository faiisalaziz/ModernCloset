// Size guides: measurement tables (cm) that products link to.
import { z } from 'zod';
import { db } from '@/lib/db';
import type { Prisma } from '@/generated/prisma/client';
import { sizeGuideTableSchema } from '@/lib/catalog/size-guide';
import { issuesToErrors } from '@/lib/catalog/validation';
import { logAudit } from '@/server/audit';
import { revalidateCatalog } from './revalidate';

type Actor = { id: string };
export type GuideResult = { ok: true; id: string } | { ok: false; message?: string; errors?: Record<string, string> };

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

export const sizeGuideInputSchema = z.object({
  name: z.string().trim().min(1, { error: 'Enter a name, e.g. “Jackets – regular fit”.' }).max(100, { error: 'Use 100 characters or fewer.' }),
  categoryId: z.preprocess(blank, z.string().max(40).optional()),
  table: sizeGuideTableSchema,
});

export async function listSizeGuides() {
  return db.sizeGuide.findMany({
    orderBy: { name: 'asc' },
    include: { category: { select: { name: true } }, _count: { select: { products: true } } },
  });
}

async function checkCategory(categoryId?: string) {
  if (categoryId && !(await db.category.findUnique({ where: { id: categoryId }, select: { id: true } }))) return { categoryId: 'That category no longer exists.' };
  return null;
}

export async function saveSizeGuide(id: string | null, raw: unknown, actor: Actor): Promise<GuideResult> {
  const parsed = sizeGuideInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: 'Please fix the highlighted cells.', errors: issuesToErrors(parsed.error) };
  const { name, categoryId, table } = parsed.data;
  const catErr = await checkCategory(categoryId);
  if (catErr) return { ok: false, errors: catErr };
  const data = { name, categoryId: categoryId ?? null, content: table as Prisma.InputJsonValue };

  if (!id) {
    const created = await db.$transaction(async (tx) => {
      const g = await tx.sizeGuide.create({ data });
      await logAudit({ tx, actor, action: 'sizeGuide.create', entity: 'SizeGuide', entityId: g.id, after: g });
      return g;
    });
    return { ok: true, id: created.id };
  }

  const before = await db.sizeGuide.findUnique({ where: { id } });
  if (!before) return { ok: false, message: 'This size guide no longer exists.' };
  await db.$transaction(async (tx) => {
    const after = await tx.sizeGuide.update({ where: { id }, data });
    await logAudit({ tx, actor, action: 'sizeGuide.update', entity: 'SizeGuide', entityId: id, before, after });
  });
  revalidateCatalog();
  return { ok: true, id };
}

/** Blocked while products use it: they'd silently lose their size information. */
export async function deleteSizeGuide(id: string, actor: Actor): Promise<{ ok: true } | { ok: false; message: string }> {
  const guide = await db.sizeGuide.findUnique({ where: { id }, include: { _count: { select: { products: true } } } });
  if (!guide) return { ok: false, message: 'This size guide no longer exists.' };
  if (guide._count.products) {
    return { ok: false, message: `${guide._count.products} product${guide._count.products === 1 ? ' uses' : 's use'} this size guide. Pick another guide for ${guide._count.products === 1 ? 'it' : 'them'} first.` };
  }
  await db.$transaction(async (tx) => {
    await tx.sizeGuide.delete({ where: { id } });
    await logAudit({ tx, actor, action: 'sizeGuide.delete', entity: 'SizeGuide', entityId: id, before: guide });
  });
  return { ok: true };
}
