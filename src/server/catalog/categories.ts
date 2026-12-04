// Categories: the only place they're written. Admin actions call these after
// requirePermission('categories.manage').
import { z } from 'zod';
import { db } from '@/lib/db';
import { Prisma } from '@/generated/prisma/client';
import { buildTree, categoryOptions, parentProblem } from '@/lib/catalog/category-tree';
import { imageProblem } from '@/lib/catalog/image-rules';
import { issuesToErrors } from '@/lib/catalog/validation';
import { SLUG_PATTERN, uniqueSlug } from '@/lib/slug';
import { logAudit } from '@/server/audit';
import { cloudinaryFolder, getCloudinary, type SignedUpload } from '@/server/cloudinary';
import { revalidateCatalog } from './revalidate';

type Actor = { id: string };
export type Result<T = object> = ({ ok: true } & T) | { ok: false; message?: string; errors?: Record<string, string> };

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, { error: 'Enter a name.' }).max(80, { error: 'Use 80 characters or fewer.' }),
  slug: z.preprocess(
    blank,
    z
      .string()
      .trim()
      .toLowerCase()
      .max(80, { error: 'Use 80 characters or fewer.' })
      .regex(SLUG_PATTERN, { error: 'Use lowercase letters, numbers and single dashes.' })
      .optional(),
  ),
  parentId: z.preprocess(blank, z.string().max(40).optional()),
  isActive: z.boolean().default(true),
  // Final sale for everything in it (and its subcategories).
  nonReturnable: z.boolean().default(false),
});

const slugTaken = (exceptId?: string) => async (slug: string) =>
  Boolean(await db.category.findFirst({ where: { slug, ...(exceptId && { id: { not: exceptId } }) }, select: { id: true } }));

const allNodes = () => db.category.findMany({ select: { id: true, parentId: true } });

/** All categories for dropdowns, in tree order with indented labels ("— Jeans"). */
export async function listCategoryOptions() {
  const all = await db.category.findMany({ select: { id: true, name: true, slug: true, parentId: true, sortOrder: true } });
  return categoryOptions(all);
}

export async function listCategoryTree() {
  const categories = await db.category.findMany({
    include: { _count: { select: { products: true, children: true, sizeGuides: true } } },
  });
  return buildTree(categories);
}

export async function createCategory(raw: Record<string, unknown>, actor: Actor): Promise<Result<{ id: string }>> {
  const parsed = categoryInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: issuesToErrors(parsed.error) };
  const input = parsed.data;

  const problem = parentProblem(null, input.parentId ?? null, await allNodes());
  if (problem) return { ok: false, errors: { parentId: problem } };

  let slug = input.slug;
  if (slug && (await slugTaken()(slug))) return { ok: false, errors: { slug: 'Another category already uses this slug.' } };
  slug ??= await uniqueSlug(input.name, slugTaken());

  try {
    const created = await db.$transaction(async (tx) => {
      const last = await tx.category.aggregate({ where: { parentId: input.parentId ?? null }, _max: { sortOrder: true } });
      const c = await tx.category.create({
        data: { name: input.name, slug: slug!, parentId: input.parentId ?? null, isActive: input.isActive, nonReturnable: input.nonReturnable, sortOrder: (last._max.sortOrder ?? -1) + 1 },
      });
      await logAudit({ tx, actor, action: 'category.create', entity: 'Category', entityId: c.id, after: c });
      return c;
    });
    revalidateCatalog();
    return { ok: true, id: created.id };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { ok: false, errors: { slug: 'Another category already uses this slug.' } };
    throw e;
  }
}

export async function updateCategory(id: string, raw: Record<string, unknown>, actor: Actor): Promise<Result> {
  const parsed = categoryInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: issuesToErrors(parsed.error) };
  const input = parsed.data;
  const before = await db.category.findUnique({ where: { id } });
  if (!before) return { ok: false, message: 'This category no longer exists.' };

  const problem = parentProblem(id, input.parentId ?? null, await allNodes());
  if (problem) return { ok: false, errors: { parentId: problem } };

  const slug = input.slug ?? (await uniqueSlug(input.name, slugTaken(id)));
  if (slug !== before.slug && (await slugTaken(id)(slug))) return { ok: false, errors: { slug: 'Another category already uses this slug.' } };

  try {
    await db.$transaction(async (tx) => {
      const moved = (input.parentId ?? null) !== before.parentId;
      const sortOrder = moved
        ? ((await tx.category.aggregate({ where: { parentId: input.parentId ?? null }, _max: { sortOrder: true } }))._max.sortOrder ?? -1) + 1
        : before.sortOrder;
      const after = await tx.category.update({
        where: { id },
        data: { name: input.name, slug, parentId: input.parentId ?? null, isActive: input.isActive, nonReturnable: input.nonReturnable, sortOrder },
      });
      await logAudit({ tx, actor, action: 'category.update', entity: 'Category', entityId: id, before, after });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { ok: false, errors: { slug: 'Another category already uses this slug.' } };
    throw e;
  }
  revalidateCatalog();
  return { ok: true };
}

export async function setCategoryActive(id: string, isActive: boolean, actor: Actor): Promise<Result> {
  const before = await db.category.findUnique({ where: { id }, select: { isActive: true } });
  if (!before) return { ok: false, message: 'This category no longer exists.' };
  await db.$transaction(async (tx) => {
    await tx.category.update({ where: { id }, data: { isActive } });
    await logAudit({ tx, actor, action: 'category.update', entity: 'Category', entityId: id, before, after: { isActive } });
  });
  revalidateCatalog();
  return { ok: true };
}

/** Blocked while the category still has products or subcategories. */
export async function deleteCategory(id: string, actor: Actor): Promise<Result> {
  const c = await db.category.findUnique({ where: { id }, include: { _count: { select: { products: true, children: true } } } });
  if (!c) return { ok: false, message: 'This category no longer exists.' };
  const blockers = [
    c._count.products && `${c._count.products} product${c._count.products === 1 ? '' : 's'} (including archived)`,
    c._count.children && `${c._count.children} subcategor${c._count.children === 1 ? 'y' : 'ies'}`,
  ].filter(Boolean);
  if (blockers.length) return { ok: false, message: `“${c.name}” still has ${blockers.join(' and ')}. Move or delete them first.` };

  await db.$transaction(async (tx) => {
    await tx.category.delete({ where: { id } });
    await logAudit({ tx, actor, action: 'category.delete', entity: 'Category', entityId: id, before: c });
  });
  if (c.imagePublicId) await getCloudinary().destroy(c.imagePublicId).catch((e) => console.error('Could not delete category image', e));
  revalidateCatalog();
  return { ok: true };
}

/** Saves the order of one parent's children (the full list of sibling ids, in order). */
export async function reorderCategories(parentId: string | null, orderedIds: string[], actor: Actor): Promise<Result> {
  const siblings = await db.category.findMany({ where: { parentId }, select: { id: true, sortOrder: true } });
  const ids = new Set(siblings.map((s) => s.id));
  if (orderedIds.length !== siblings.length || orderedIds.some((id) => !ids.has(id))) {
    return { ok: false, message: 'The categories changed in another tab. Reload and try again.' };
  }
  await db.$transaction(async (tx) => {
    for (const [sortOrder, id] of orderedIds.entries()) await tx.category.update({ where: { id }, data: { sortOrder } });
    await logAudit({ tx, actor, action: 'category.reorder', entity: 'Category', entityId: parentId ?? 'root', before: { order: siblings.sort((a, b) => a.sortOrder - b.sortOrder).map((s) => s.id) }, after: { order: orderedIds } });
  });
  revalidateCatalog();
  return { ok: true };
}

// ───────── Image ─────────

export const categoryFolder = (id: string) => cloudinaryFolder(`categories/${id}`);

export async function requestCategoryUpload(id: string): Promise<Result<{ upload: SignedUpload }>> {
  const cloudinary = getCloudinary();
  if (!cloudinary.configured()) return { ok: false, message: 'Image uploads aren’t set up yet: add the Cloudinary keys to .env.' };
  if (!(await db.category.findUnique({ where: { id }, select: { id: true } }))) return { ok: false, message: 'This category no longer exists.' };
  return { ok: true, upload: cloudinary.signUpload(categoryFolder(id)) };
}

const uploadedSchema = z.object({ publicId: z.string().min(1).max(300), version: z.union([z.string(), z.number()]), signature: z.string().min(1).max(100) });

/** Same checks as product images: our signature, this category's folder, JPG/PNG/WebP ≤ 5 MB per Cloudinary. */
export async function attachCategoryImage(id: string, raw: unknown, actor: Actor): Promise<Result<{ url: string }>> {
  const parsed = uploadedSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: 'Upload details are missing.' };
  const { publicId, version, signature } = parsed.data;
  const cloudinary = getCloudinary();
  if (!cloudinary.verifyUploadSignature(publicId, version, signature)) return { ok: false, message: 'That upload could not be verified.' };
  if (!publicId.startsWith(`${categoryFolder(id)}/`)) return { ok: false, message: 'That image belongs to a different category.' };
  const asset = await cloudinary.getAsset(publicId);
  if (!asset) return { ok: false, message: 'The uploaded image could not be found. Please try again.' };
  const problem = imageProblem(asset);
  if (problem) {
    await cloudinary.destroy(publicId).catch(() => {});
    return { ok: false, message: problem };
  }

  const before = await db.category.findUnique({ where: { id }, select: { imageUrl: true, imagePublicId: true } });
  if (!before) return { ok: false, message: 'This category no longer exists.' };
  await db.$transaction(async (tx) => {
    await tx.category.update({ where: { id }, data: { imageUrl: asset.secureUrl, imagePublicId: publicId } });
    await logAudit({ tx, actor, action: 'category.image', entity: 'Category', entityId: id, before, after: { imageUrl: asset.secureUrl, imagePublicId: publicId } });
  });
  if (before.imagePublicId && before.imagePublicId !== publicId) await cloudinary.destroy(before.imagePublicId).catch(() => {});
  revalidateCatalog();
  return { ok: true, url: asset.secureUrl };
}

export async function removeCategoryImage(id: string, actor: Actor): Promise<Result> {
  const before = await db.category.findUnique({ where: { id }, select: { imageUrl: true, imagePublicId: true } });
  if (!before) return { ok: false, message: 'This category no longer exists.' };
  await db.$transaction(async (tx) => {
    await tx.category.update({ where: { id }, data: { imageUrl: null, imagePublicId: null } });
    await logAudit({ tx, actor, action: 'category.image', entity: 'Category', entityId: id, before, after: { imageUrl: null } });
  });
  if (before.imagePublicId) await getCloudinary().destroy(before.imagePublicId).catch(() => {});
  revalidateCatalog();
  return { ok: true };
}
