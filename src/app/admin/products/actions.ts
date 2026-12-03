'use server';

import { redirect } from 'next/navigation';
import { AuthRequiredError, ForbiddenError, requirePermission, type CurrentUser } from '@/server/auth/session';
import * as images from '@/server/catalog/images';
import * as products from '@/server/catalog/products';

// Every action re-checks the permission itself: server actions can be called directly,
// so hiding buttons is never the protection.
type Denied = { ok: false; message: string };

async function guard(): Promise<CurrentUser | Denied> {
  try {
    return await requirePermission('products.manage');
  } catch (e) {
    if (e instanceof AuthRequiredError) return { ok: false, message: 'Your session has ended. Please log in again.' };
    if (e instanceof ForbiddenError) return { ok: false, message: "You don't have access to products." };
    throw e;
  }
}
const denied = (x: CurrentUser | Denied): x is Denied => 'ok' in x;
const str = (v: unknown) => (typeof v === 'string' ? v : '');

export type ProductFormState = {
  ok?: boolean;
  message?: string;
  errors?: Record<string, string>;
  notices?: string[];
  conflict?: boolean;
  /** Bumps on every successful save so the form can react. */
  savedAt?: number;
};

function productFields(formData: FormData) {
  const get = (k: string) => str(formData.get(k));
  return {
    name: get('name'),
    slug: get('slug'),
    categoryId: get('categoryId'),
    status: get('status') || 'DRAFT',
    tags: formData.getAll('tags').map(str),
    launchAt: get('launchAt'),
    showBeforeLaunch: formData.get('showBeforeLaunch') === 'on',
    description: get('description'),
    fabric: get('fabric'),
    fit: get('fit'),
    careInstructions: get('careInstructions'),
    defaultMrp: get('defaultMrp'),
    defaultPrice: get('defaultPrice'),
    gstRateOverride: get('gstRateOverride'),
    hsnCode: get('hsnCode'),
    nonReturnable: formData.get('nonReturnable') === 'on',
    seoTitle: get('seoTitle'),
    seoDescription: get('seoDescription'),
    sizeGuideId: get('sizeGuideId'),
    sizeGuideNote: get('sizeGuideNote'),
  };
}

export async function saveProductAction(_prev: ProductFormState, formData: FormData): Promise<ProductFormState> {
  const user = await guard();
  if (denied(user)) return user;

  const id = str(formData.get('id'));
  if (!id) {
    const result = await products.createProduct(productFields(formData), user);
    if (!result.ok) return result;
    redirect(`/admin/products/${result.id}?created=1`);
  }

  let variants: unknown = [];
  try {
    variants = JSON.parse(str(formData.get('variants')) || '[]');
  } catch {
    return { ok: false, message: 'The variant list could not be read. Reload and try again.' };
  }
  const result = await products.updateProduct(id, productFields(formData), variants, str(formData.get('updatedAt')), user);
  if (!result.ok) return result;
  return { ok: true, message: 'Saved.', notices: result.notices, savedAt: Date.now() };
}

export type BulkState = { ok?: boolean; message?: string; failed?: { name: string; problems: string[] }[]; at?: number };

export async function bulkStatusAction(_prev: BulkState, formData: FormData): Promise<BulkState> {
  const user = await guard();
  if (denied(user)) return user;
  const op = str(formData.get('op'));
  const status = op === 'publish' ? 'PUBLISHED' : op === 'unpublish' ? 'DRAFT' : op === 'archive' ? 'ARCHIVED' : null;
  const ids = formData.getAll('ids').map(str).filter(Boolean);
  if (!status) return { ok: false, message: 'Choose an action.', at: Date.now() };
  if (!ids.length) return { ok: false, message: 'Select at least one product.', at: Date.now() };

  const result = await products.setProductsStatus(ids, status, user);
  const verb = { PUBLISHED: 'Published', DRAFT: 'Unpublished', ARCHIVED: 'Archived' }[status];
  return {
    ok: result.failed.length === 0,
    message: `${verb} ${result.updated} product${result.updated === 1 ? '' : 's'}.${result.failed.length ? ` ${result.failed.length} couldn't be published.` : ''}`,
    failed: result.failed.map(({ name, problems }) => ({ name, problems })),
    at: Date.now(),
  };
}

export async function deleteProductAction(productId: string) {
  const user = await guard();
  if (denied(user)) return user;
  const result = await products.deleteProduct(str(productId), user);
  if (!result.ok) return result;
  redirect('/admin/products?deleted=1');
}

export async function duplicateProductAction(productId: string) {
  const user = await guard();
  if (denied(user)) return user;
  const result = await products.duplicateProduct(str(productId), user);
  if (!result.ok) return result;
  redirect(`/admin/products/${result.id}?duplicated=1`);
}

export async function archiveProductAction(productId: string) {
  const user = await guard();
  if (denied(user)) return user;
  await products.setProductsStatus([str(productId)], 'ARCHIVED', user);
  return { ok: true as const };
}

export async function createColorAction(name: string, hex: string) {
  const user = await guard();
  if (denied(user)) return user;
  return products.createColor({ name, hex }, user);
}

// ───────── Images ─────────

export async function requestUploadAction(productId: string) {
  const user = await guard();
  if (denied(user)) return user;
  return images.requestUpload(str(productId));
}

export async function attachImageAction(productId: string, uploaded: { publicId: string; version: number | string; signature: string }) {
  const user = await guard();
  if (denied(user)) return user;
  return images.attachImage(str(productId), uploaded, user);
}

export async function saveImagesAction(productId: string, items: { id: string; alt: string; colorId: string | null }[]) {
  const user = await guard();
  if (denied(user)) return user;
  return images.saveImages(str(productId), items, user);
}

export async function deleteImageAction(productId: string, imageId: string) {
  const user = await guard();
  if (denied(user)) return user;
  return images.deleteImage(str(productId), str(imageId), user);
}
