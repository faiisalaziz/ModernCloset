// Product management: the only place products and variants are written.
// Server actions call these after requirePermission('products.manage').
import { z } from 'zod';
import { db } from '@/lib/db';
import { Prisma, type ProductStatus } from '@/generated/prisma/client';
import { publishProblems } from '@/lib/catalog/publish-rules';
import { buildSku } from '@/lib/catalog/sku';
import { issuesToErrors, productInputSchema, variantsInputSchema, type VariantInput } from '@/lib/catalog/validation';
import { removalOutcome } from '@/lib/catalog/variants';
import { logAudit } from '@/server/audit';
import { getSettings } from '@/server/settings';
import { getCloudinary } from '@/server/cloudinary';
import { revalidateCatalog } from './revalidate';

type Tx = Prisma.TransactionClient;
export type Actor = { id: string; name?: string | null; email?: string };

export type SaveResult =
  | { ok: true; id: string; updatedAt: string; notices: string[] }
  | { ok: false; message?: string; errors?: Record<string, string>; conflict?: boolean };

class SaveError extends Error {
  constructor(
    message: string,
    public errors?: Record<string, string>,
    public conflict = false,
  ) {
    super(message);
  }
}

const isUniqueViolation = (e: unknown, field: string) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && JSON.stringify(e.meta ?? {}).includes(field);

const isCheckViolation = (e: unknown, name: string) => String((e as Error)?.message ?? '').includes(name);

function productData(p: z.infer<typeof productInputSchema>) {
  return {
    name: p.name,
    slug: p.slug,
    categoryId: p.categoryId,
    tags: p.tags,
    launchAt: p.launchAt ?? null,
    description: p.description ?? null,
    fabric: p.fabric ?? null,
    fit: p.fit ?? null,
    careInstructions: p.careInstructions ?? null,
    defaultMrp: p.defaultMrp ?? null,
    defaultPrice: p.defaultPrice ?? null,
    gstRateOverride: p.gstRateOverride ?? null,
    seoTitle: p.seoTitle ?? null,
    seoDescription: p.seoDescription ?? null,
    sizeGuideId: p.sizeGuideId ?? null,
    sizeGuideNote: p.sizeGuideNote ?? null,
  };
}

async function checkReferences(tx: Tx, p: { categoryId: string; sizeGuideId?: string }) {
  const errors: Record<string, string> = {};
  if (!(await tx.category.findUnique({ where: { id: p.categoryId }, select: { id: true } }))) errors.categoryId = 'Choose a category.';
  if (p.sizeGuideId && !(await tx.sizeGuide.findUnique({ where: { id: p.sizeGuideId }, select: { id: true } }))) {
    errors.sizeGuideId = 'That size guide no longer exists.';
  }
  if (Object.keys(errors).length) throw new SaveError('Please fix the highlighted fields.', errors);
}

async function nextSkuNumber(tx: Tx) {
  const counter = await tx.counter.upsert({
    where: { key: 'product.sku' },
    create: { key: 'product.sku', value: 1 },
    update: { value: { increment: 1 } },
  });
  return counter.value;
}

async function publishFacts(tx: Tx, productId: string) {
  const p = await tx.product.findUniqueOrThrow({
    where: { id: productId },
    select: {
      sizeGuideId: true,
      sizeGuideNote: true,
      _count: { select: { images: true, variants: { where: { isActive: true } } } },
    },
  });
  return { imageCount: p._count.images, activeVariantCount: p._count.variants, sizeGuideId: p.sizeGuideId, sizeGuideNote: p.sizeGuideNote };
}

function toResult(e: unknown): SaveResult {
  if (e instanceof SaveError) return { ok: false, message: e.message, errors: e.errors, conflict: e.conflict || undefined };
  if (isUniqueViolation(e, 'slug')) return { ok: false, errors: { slug: 'Another product already uses this slug.' } };
  throw e;
}

// ───────────────────────── Create ─────────────────────────

/** New products always start as drafts: images and variants are added after the first save. */
export async function createProduct(raw: Record<string, unknown>, actor: Actor): Promise<SaveResult> {
  const parsed = productInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: 'Please fix the highlighted fields.', errors: issuesToErrors(parsed.error) };
  const p = parsed.data;

  try {
    const product = await db.$transaction(async (tx) => {
      await checkReferences(tx, p);
      const created = await tx.product.create({ data: { ...productData(p), status: 'DRAFT', skuNumber: await nextSkuNumber(tx) } });
      await logAudit({ tx, actor, action: 'product.create', entity: 'Product', entityId: created.id, after: created });
      return created;
    });
    revalidateCatalog([product.slug]);
    return { ok: true, id: product.id, updatedAt: product.updatedAt.toISOString(), notices: ['Draft saved. Now add variants and images.'] };
  } catch (e) {
    return toResult(e);
  }
}

// ───────────────────────── Update ─────────────────────────

export async function updateProduct(
  id: string,
  raw: Record<string, unknown>,
  rawVariants: unknown,
  expectedUpdatedAt: string,
  actor: Actor,
): Promise<SaveResult> {
  const parsed = productInputSchema.safeParse(raw);
  const parsedVariants = variantsInputSchema.safeParse(rawVariants ?? []);
  if (!parsed.success || !parsedVariants.success) {
    return {
      ok: false,
      message: 'Please fix the highlighted fields.',
      errors: {
        ...(parsed.success ? {} : issuesToErrors(parsed.error)),
        ...(parsedVariants.success ? {} : issuesToErrors(parsedVariants.error, 'variants')),
      },
    };
  }
  const p = parsed.data;
  const variants = parsedVariants.data;
  const expected = new Date(expectedUpdatedAt);
  if (Number.isNaN(expected.getTime())) return { ok: false, message: 'Reload the page and try again.' };

  const notices: string[] = [];
  let priceChangedVariantIds: string[] = [];

  try {
    const saved = await db.$transaction(async (tx) => {
      const before = await tx.product.findUnique({
        where: { id },
        include: {
          variants: { include: { _count: { select: { orderItems: true, stockMovements: true } } } },
        },
      });
      if (!before) throw new SaveError('This product no longer exists.');
      await checkReferences(tx, p);

      // Someone else saved since this form was opened? Stop instead of overwriting.
      const { count } = await tx.product.updateMany({
        where: { id, updatedAt: expected },
        data: productData(p),
      });
      if (count === 0) throw await conflictError(tx, id);

      const result = await syncVariants(tx, id, before.variants, variants, actor);
      notices.push(...result.notices);
      priceChangedVariantIds = result.priceChanged;

      // Status last, so the publish rules see the saved variants.
      if (p.status !== before.status) {
        if (p.status === 'PUBLISHED') {
          const problems = publishProblems(await publishFacts(tx, id));
          if (problems.length) throw new SaveError(`Can't publish yet: ${problems.join(' ')}`, { status: problems.join(' ') });
        }
        await tx.product.update({ where: { id }, data: { status: p.status } });
      } else if (p.status === 'PUBLISHED') {
        // Still published: the edit mustn't break the rules (e.g. last variant deactivated).
        const problems = publishProblems(await publishFacts(tx, id));
        if (problems.length) throw new SaveError(`A published product needs: ${problems.join(' ')} Unpublish it first.`);
      }

      const after = await tx.product.findUniqueOrThrow({ where: { id }, include: { variants: true } });
      await logAudit({
        tx,
        actor,
        action: p.status === 'ARCHIVED' && before.status !== 'ARCHIVED' ? 'product.archive' : 'product.update',
        entity: 'Product',
        entityId: id,
        before: snapshot(before),
        after: snapshot(after),
      });
      return after;
    });

    if (priceChangedVariantIds.length) {
      const carts = await db.cartItem.count({ where: { variantId: { in: priceChangedVariantIds } } });
      if (carts) notices.push(`Price changed on items in ${carts} cart${carts === 1 ? '' : 's'}. Those shoppers will see the new price.`);
    }
    revalidateCatalog([saved.slug]);
    return { ok: true, id, updatedAt: saved.updatedAt.toISOString(), notices };
  } catch (e) {
    return toResult(e);
  }
}

function snapshot(p: { variants: { sku: string; mrp: number; price: number; stock: number; isActive: boolean }[] } & Record<string, unknown>) {
  const { variants, ...fields } = p;
  return { ...fields, variants: variants.map(({ sku, mrp, price, stock, isActive }) => ({ sku, mrp, price, stock, isActive })) };
}

async function conflictError(tx: Tx, id: string) {
  const current = await tx.product.findUnique({ where: { id }, select: { updatedAt: true } });
  if (!current) return new SaveError('This product no longer exists.');
  const last = await tx.auditLog.findFirst({
    where: { entity: 'Product', entityId: id },
    orderBy: { createdAt: 'desc' },
    include: { actor: { select: { name: true, email: true } } },
  });
  const who = last?.actor?.name || last?.actor?.email || 'someone else';
  const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short', dateStyle: 'medium' }).format(current.updatedAt);
  return new SaveError(`${who} saved this product at ${when}, after you opened it. Reload to see their changes; your edits weren't saved.`, undefined, true);
}

type ExistingVariant = Prisma.ProductVariantGetPayload<{ include: { _count: { select: { orderItems: true; stockMovements: true } } } }>;

async function syncVariants(tx: Tx, productId: string, existing: ExistingVariant[], incoming: VariantInput[], actor: Actor) {
  const notices: string[] = [];
  const priceChanged: string[] = [];
  const byId = new Map(existing.map((v) => [v.id, v]));

  // SKUs used by other products.
  const taken = await tx.productVariant.findMany({
    where: { sku: { in: incoming.map((v) => v.sku) }, productId: { not: productId } },
    select: { sku: true },
  });
  if (taken.length) {
    const takenSet = new Set(taken.map((t) => t.sku));
    const errors: Record<string, string> = {};
    incoming.forEach((v, i) => {
      if (takenSet.has(v.sku)) errors[`variants.${i}.sku`] = 'Another product already uses this SKU.';
    });
    throw new SaveError('Some SKUs are already in use.', errors);
  }

  // Removed from the matrix: delete if it never mattered, otherwise deactivate.
  const keep = new Set(incoming.filter((v) => v.id).map((v) => v.id));
  let deactivated = 0;
  for (const v of existing) {
    if (keep.has(v.id)) continue;
    const outcome = removalOutcome({
      id: v.id,
      originalStock: v.stock + v.reservedStock,
      ordered: v._count.orderItems > 0 || v._count.stockMovements > 0,
    });
    if (outcome === 'delete') await tx.productVariant.delete({ where: { id: v.id } });
    else if (v.isActive) {
      await tx.productVariant.update({ where: { id: v.id }, data: { isActive: false } });
      deactivated++;
    }
  }
  if (deactivated) {
    notices.push(`${deactivated} removed variant${deactivated === 1 ? ' has' : 's have'} stock or history, so ${deactivated === 1 ? 'it was' : 'they were'} deactivated instead of deleted.`);
  }

  for (const [i, v] of incoming.entries()) {
    if (v.id) {
      const old = byId.get(v.id);
      if (!old) throw new SaveError('A variant was removed by someone else. Reload and try again.', undefined, true);
      // Stock is applied as a change, so sales made while the form was open aren't lost.
      const delta = v.stock - v.originalStock;
      try {
        await tx.productVariant.update({
          where: { id: v.id },
          data: { sku: v.sku, mrp: v.mrp, price: v.price, isActive: v.isActive, ...(delta && { stock: { increment: delta } }) },
        });
      } catch (e) {
        if (isCheckViolation(e, 'stock_nonnegative') || isCheckViolation(e, 'reserved_lte_stock')) {
          throw new SaveError('Stock changed while you were editing.', {
            [`variants.${i}.stock`]: `Only ${old.stock} in stock now (${old.reservedStock} held by unpaid orders). Reload and try again.`,
          });
        }
        throw e;
      }
      if (delta) await recordStock(tx, v.id, delta, actor);
      if (old.price !== v.price) priceChanged.push(v.id);
    } else {
      const created = await tx.productVariant.create({
        data: { productId, colorId: v.colorId, size: v.size, sku: v.sku, mrp: v.mrp, price: v.price, stock: v.stock, isActive: v.isActive },
      });
      if (v.stock > 0) await recordStock(tx, created.id, v.stock, actor);
    }
  }
  return { notices, priceChanged };
}

/** Every stock change leaves a StockMovement row (positive = in, negative = out). */
async function recordStock(tx: Tx, variantId: string, change: number, actor: Actor) {
  await tx.stockMovement.create({
    data: { variantId, change, reason: change > 0 ? 'RESTOCK' : 'ADJUSTMENT', refType: 'ProductForm', createdById: actor.id },
  });
}

// ───────────────────────── Status, archive, delete ─────────────────────────

export type BulkResult = { updated: number; failed: { id: string; name: string; problems: string[] }[] };

/** Publish / unpublish (→ DRAFT) / archive several products. Publishing checks the rules per product. */
export async function setProductsStatus(ids: string[], status: ProductStatus, actor: Actor): Promise<BulkResult> {
  const result: BulkResult = { updated: 0, failed: [] };
  const slugs: string[] = [];
  for (const id of [...new Set(ids)].slice(0, 200)) {
    await db.$transaction(async (tx) => {
      const product = await tx.product.findUnique({ where: { id }, select: { id: true, name: true, slug: true, status: true } });
      if (!product || product.status === status) return;
      if (status === 'PUBLISHED') {
        const problems = publishProblems(await publishFacts(tx, id));
        if (problems.length) {
          result.failed.push({ id, name: product.name, problems });
          return;
        }
      }
      await tx.product.update({ where: { id }, data: { status } });
      await logAudit({
        tx,
        actor,
        action: status === 'ARCHIVED' ? 'product.archive' : 'product.status',
        entity: 'Product',
        entityId: id,
        before: { status: product.status },
        after: { status },
      });
      result.updated++;
      slugs.push(product.slug);
    });
  }
  revalidateCatalog(slugs);
  return result;
}

/** Hard delete, only for products that were never ordered. Everything else must be archived. */
export async function deleteProduct(id: string, actor: Actor): Promise<{ ok: true } | { ok: false; message: string }> {
  const product = await db.product.findUnique({ where: { id }, include: { variants: true, images: true } });
  if (!product) return { ok: false, message: 'This product no longer exists.' };
  const ordered = await db.orderItem.count({ where: { variant: { productId: id } } });
  if (ordered) return { ok: false, message: `This product is in ${ordered} order line${ordered === 1 ? '' : 's'}, so it can only be archived, never deleted.` };

  await db.$transaction(async (tx) => {
    const variantIds = product.variants.map((v) => v.id);
    // Stock history only describes this never-sold product; the audit entry keeps the record.
    await tx.stockMovement.deleteMany({ where: { variantId: { in: variantIds } } });
    await tx.product.delete({ where: { id } }); // variants, images, wishlist and cart lines go with it
    await logAudit({ tx, actor, action: 'product.delete', entity: 'Product', entityId: id, before: snapshot(product) });
  });

  await destroyUnusedAssets(product.images.map((i) => i.publicId));
  revalidateCatalog([product.slug]);
  return { ok: true };
}

/** Removes Cloudinary files no product image points to any more (copies can share files). */
export async function destroyUnusedAssets(publicIds: (string | null)[]) {
  const failures: string[] = [];
  for (const publicId of new Set(publicIds.filter((x): x is string => !!x))) {
    if (await db.productImage.count({ where: { publicId } })) continue;
    try {
      await getCloudinary().destroy(publicId);
    } catch (e) {
      console.error(`Could not delete ${publicId} from Cloudinary`, e);
      failures.push(publicId);
    }
  }
  return failures;
}

// ───────────────────────── Duplicate ─────────────────────────

/** Copies a product as a new draft: everything except slug, SKUs and stock. */
export async function duplicateProduct(id: string, actor: Actor): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const source = await db.product.findUnique({
    where: { id },
    include: { category: true, variants: { include: { color: true } }, images: { orderBy: { position: 'asc' } } },
  });
  if (!source) return { ok: false, message: 'This product no longer exists.' };
  const settings = await getSettings();

  const copy = await db.$transaction(async (tx) => {
    let slug = `${source.slug}-copy`.slice(0, 160);
    for (let n = 2; await tx.product.findUnique({ where: { slug }, select: { id: true } }); n++) slug = `${source.slug}-copy-${n}`.slice(0, 160);
    const number = await nextSkuNumber(tx);
    // Two colours can share a short code (e.g. GRY); keep SKUs unique within the copy.
    const used = new Set<string>();
    const uniqueSku = (sku: string) => {
      let candidate = sku;
      for (let n = 2; used.has(candidate); n++) candidate = `${sku}-${n}`;
      used.add(candidate);
      return candidate;
    };

    const created = await tx.product.create({
      data: {
        name: `${source.name} (copy)`.slice(0, 150),
        slug,
        status: 'DRAFT',
        skuNumber: number,
        categoryId: source.categoryId,
        tags: source.tags,
        launchAt: source.launchAt,
        description: source.description,
        fabric: source.fabric,
        fit: source.fit,
        careInstructions: source.careInstructions,
        defaultMrp: source.defaultMrp,
        defaultPrice: source.defaultPrice,
        gstRateOverride: source.gstRateOverride,
        seoTitle: source.seoTitle,
        seoDescription: source.seoDescription,
        sizeGuideId: source.sizeGuideId,
        sizeGuideNote: source.sizeGuideNote,
        variants: {
          create: source.variants.map((v) => ({
            colorId: v.colorId,
            size: v.size,
            mrp: v.mrp,
            price: v.price,
            isActive: v.isActive,
            stock: 0,
            sku: uniqueSku(buildSku({ brand: settings['catalog.skuBrand'], category: source.category.slug, color: v.color.name, size: v.size, number })),
          })),
        },
        images: {
          create: source.images.map(({ colorId, url, publicId, alt, position, width, height, bytes, format }) => ({
            colorId,
            url,
            publicId,
            alt,
            position,
            width,
            height,
            bytes,
            format,
          })),
        },
      },
    });
    await logAudit({ tx, actor, action: 'product.duplicate', entity: 'Product', entityId: created.id, after: { from: source.id, slug } });
    return created;
  });
  revalidateCatalog([copy.slug]);
  return { ok: true, id: copy.id };
}

// ───────────────────────── Reading ─────────────────────────

const PRODUCT_SORTS = ['updatedAt', 'createdAt', 'name', 'status'] as const;
const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

export const productListQuerySchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  categoryId: z.preprocess(blank, z.string().max(40).optional()),
  status: z.preprocess(blank, z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional()).catch(undefined),
  tag: z.preprocess(blank, z.enum(['NEW', 'BESTSELLER', 'LIMITED']).optional()).catch(undefined),
  sort: z.enum(PRODUCT_SORTS).catch('updatedAt'),
  dir: z.enum(['asc', 'desc']).catch('desc'),
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(5).max(100).catch(20),
});

export type ProductListQuery = z.infer<typeof productListQuerySchema>;

export function parseProductListQuery(params: Record<string, string | string[] | undefined>): ProductListQuery {
  const flat = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const parsed = productListQuerySchema.safeParse(flat);
  return parsed.success ? parsed.data : productListQuerySchema.parse({});
}

export async function listProducts(query: ProductListQuery) {
  const settings = await getSettings();
  const threshold = settings['inventory.lowStockThreshold'];
  const where: Prisma.ProductWhereInput = {
    ...(query.categoryId && { categoryId: query.categoryId }),
    ...(query.status ? { status: query.status } : { status: { not: 'ARCHIVED' } }),
    ...(query.tag && { tags: { has: query.tag } }),
    ...(query.q && {
      OR: [
        { name: { contains: query.q, mode: 'insensitive' } },
        { slug: { contains: query.q, mode: 'insensitive' } },
        { variants: { some: { sku: { contains: query.q, mode: 'insensitive' } } } },
      ],
    }),
  };

  const [products, total] = await Promise.all([
    db.product.findMany({
      where,
      orderBy: [{ [query.sort]: query.dir }, { id: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: {
        category: { select: { name: true } },
        images: { orderBy: { position: 'asc' }, take: 1, select: { url: true, alt: true } },
        variants: { select: { price: true, stock: true, isActive: true } },
      },
    }),
    db.product.count({ where }),
  ]);

  const rows = products.map((p) => {
    const active = p.variants.filter((v) => v.isActive);
    const prices = active.map((v) => v.price);
    return {
      id: p.id,
      name: p.name,
      slug: p.slug,
      status: p.status,
      tags: p.tags,
      category: p.category.name,
      updatedAt: p.updatedAt,
      cover: p.images[0] ?? null,
      minPrice: prices.length ? Math.min(...prices) : null,
      maxPrice: prices.length ? Math.max(...prices) : null,
      totalStock: active.reduce((sum, v) => sum + v.stock, 0),
      lowStock: active.filter((v) => v.stock <= threshold).length,
      variantCount: active.length,
    };
  });
  return { rows, total, threshold };
}

export async function getProductForEdit(id: string) {
  return db.product.findUnique({
    where: { id },
    include: {
      category: true,
      variants: {
        orderBy: [{ color: { name: 'asc' } }, { createdAt: 'asc' }],
        include: { color: true, _count: { select: { orderItems: true, stockMovements: true } } },
      },
      images: { orderBy: { position: 'asc' } },
    },
  });
}

/** Lookup lists for the product form. */
export async function getProductFormOptions() {
  const [categories, colors, sizeGuides, settings] = await Promise.all([
    db.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, name: true, slug: true } }),
    db.color.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, hex: true } }),
    db.sizeGuide.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    getSettings(),
  ]);
  return { categories, colors, sizeGuides, sizeGroups: settings['catalog.sizeGroups'], skuBrand: settings['catalog.skuBrand'] };
}

// ───────────────────────── Colours ─────────────────────────

const colorSchema = z.object({
  name: z.string().trim().min(1, { error: 'Enter a colour name.' }).max(40),
  hex: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, { error: 'Pick a colour.' }),
});

export async function createColor(raw: Record<string, unknown>, actor: Actor) {
  const parsed = colorSchema.safeParse(raw);
  if (!parsed.success) return { ok: false as const, errors: issuesToErrors(parsed.error) };
  const name = parsed.data.name.replace(/\b\w/g, (c) => c.toUpperCase());
  try {
    const color = await db.$transaction(async (tx) => {
      const c = await tx.color.create({ data: { name, hex: parsed.data.hex.toLowerCase() } });
      await logAudit({ tx, actor, action: 'color.create', entity: 'Color', entityId: c.id, after: c });
      return c;
    });
    return { ok: true as const, color: { id: color.id, name: color.name, hex: color.hex } };
  } catch (e) {
    if (isUniqueViolation(e, 'name')) return { ok: false as const, errors: { name: 'That colour already exists.' } };
    throw e;
  }
}
