// Product images: the browser uploads straight to Cloudinary with a signature from us,
// then tells us the result. We only save it after checking, with Cloudinary itself,
// that the file really is ours, is a JPG/PNG/WebP and is at most 5 MB.
import { z } from 'zod';
import { db } from '@/lib/db';
import { imageProblem } from '@/lib/catalog/image-rules';
import { logAudit } from '@/server/audit';
import { cloudinaryFolder, getCloudinary, type SignedUpload } from '@/server/cloudinary';
import type { Actor } from './products';
import { destroyUnusedAssets } from './products';
import { revalidateCatalog } from './revalidate';

export type ImageResult<T = object> = ({ ok: true } & T) | { ok: false; message: string };

export const productFolder = (productId: string) => cloudinaryFolder(`products/${productId}`);

export async function requestUpload(productId: string): Promise<ImageResult<{ upload: SignedUpload }>> {
  const cloudinary = getCloudinary();
  if (!cloudinary.configured()) return { ok: false, message: 'Image uploads aren’t set up yet: add the Cloudinary keys to .env.' };
  if (!(await db.product.findUnique({ where: { id: productId }, select: { id: true } }))) return { ok: false, message: 'This product no longer exists.' };
  return { ok: true, upload: cloudinary.signUpload(productFolder(productId)) };
}

const uploadedSchema = z.object({
  publicId: z.string().min(1).max(300),
  version: z.union([z.string(), z.number()]),
  signature: z.string().min(1).max(100),
});

export async function attachImage(productId: string, raw: unknown, actor: Actor): Promise<ImageResult<{ image: { id: string; url: string; alt: string | null; colorId: string | null; position: number } }>> {
  const parsed = uploadedSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: 'Upload details are missing.' };
  const { publicId, version, signature } = parsed.data;
  const cloudinary = getCloudinary();

  // 1. It came from our Cloudinary account, into this product's folder.
  if (!cloudinary.verifyUploadSignature(publicId, version, signature)) return { ok: false, message: 'That upload could not be verified.' };
  if (!publicId.startsWith(`${productFolder(productId)}/`)) return { ok: false, message: 'That image belongs to a different product.' };

  // 2. The stored file itself: ask Cloudinary, don't trust the browser.
  const asset = await cloudinary.getAsset(publicId);
  if (!asset) return { ok: false, message: 'The uploaded image could not be found. Please try again.' };
  const problem = imageProblem(asset);
  if (problem) {
    await cloudinary.destroy(publicId).catch((e) => console.error('Could not remove rejected upload', publicId, e));
    return { ok: false, message: problem };
  }

  const existing = await db.productImage.findFirst({ where: { productId, publicId } });
  if (existing) return { ok: true, image: existing };

  const image = await db.$transaction(async (tx) => {
    const last = await tx.productImage.aggregate({ where: { productId }, _max: { position: true } });
    const created = await tx.productImage.create({
      data: {
        productId,
        url: asset.secureUrl,
        publicId,
        position: (last._max.position ?? -1) + 1,
        width: asset.width,
        height: asset.height,
        bytes: asset.bytes,
        format: asset.format,
      },
    });
    await logAudit({ tx, actor, action: 'product.image.add', entity: 'Product', entityId: productId, after: { imageId: created.id, publicId, bytes: asset.bytes, format: asset.format } });
    return created;
  });
  await revalidateProduct(productId);
  return { ok: true, image };
}

const imagesUpdateSchema = z
  .array(
    z.object({
      id: z.string().min(1),
      alt: z.string().trim().max(200, { error: 'Alt text is at most 200 characters.' }).optional().default(''),
      colorId: z.string().nullable().optional(),
    }),
  )
  .max(60);

/** Saves order (first = cover), alt text and colour for all of a product's images. */
export async function saveImages(productId: string, raw: unknown, actor: Actor): Promise<ImageResult> {
  const parsed = imagesUpdateSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid image details.' };
  const items = parsed.data;

  const current = await db.productImage.findMany({ where: { productId } });
  const ids = new Set(current.map((i) => i.id));
  if (items.length !== current.length || items.some((i) => !ids.has(i.id))) {
    return { ok: false, message: 'The images changed in another tab. Reload and try again.' };
  }
  const colorIds = [...new Set(items.map((i) => i.colorId).filter((c): c is string => !!c))];
  if (colorIds.length && (await db.color.count({ where: { id: { in: colorIds } } })) !== colorIds.length) {
    return { ok: false, message: 'One of the colours no longer exists.' };
  }

  await db.$transaction(async (tx) => {
    for (const [position, item] of items.entries()) {
      await tx.productImage.update({ where: { id: item.id }, data: { position, alt: item.alt || null, colorId: item.colorId ?? null } });
    }
    await logAudit({
      tx,
      actor,
      action: 'product.image.update',
      entity: 'Product',
      entityId: productId,
      before: current.sort((a, b) => a.position - b.position).map(({ id, alt, colorId }) => ({ id, alt, colorId })),
      after: items,
    });
  });
  await revalidateProduct(productId);
  return { ok: true };
}

export async function deleteImage(productId: string, imageId: string, actor: Actor): Promise<ImageResult<{ notice?: string }>> {
  const image = await db.productImage.findFirst({ where: { id: imageId, productId } });
  if (!image) return { ok: false, message: 'That image was already removed.' };
  const product = await db.product.findUniqueOrThrow({ where: { id: productId }, select: { status: true, _count: { select: { images: true } } } });
  if (product.status === 'PUBLISHED' && product._count.images <= 1) {
    return { ok: false, message: 'A published product needs at least one image. Add another first, or unpublish.' };
  }

  await db.$transaction(async (tx) => {
    await tx.productImage.delete({ where: { id: imageId } });
    const rest = await tx.productImage.findMany({ where: { productId }, orderBy: { position: 'asc' } });
    for (const [position, img] of rest.entries()) {
      if (img.position !== position) await tx.productImage.update({ where: { id: img.id }, data: { position } });
    }
    await logAudit({ tx, actor, action: 'product.image.delete', entity: 'Product', entityId: productId, before: { imageId, publicId: image.publicId, url: image.url } });
  });

  const failed = await destroyUnusedAssets([image.publicId]);
  await revalidateProduct(productId);
  return { ok: true, notice: failed.length ? 'Removed from the product, but Cloudinary didn’t confirm the file was deleted.' : undefined };
}

async function revalidateProduct(productId: string) {
  const p = await db.product.findUnique({ where: { id: productId }, select: { slug: true } });
  if (p) revalidateCatalog([p.slug]);
}
