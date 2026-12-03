'use server';

import { redirect } from 'next/navigation';
import { guardAction, isDenied } from '@/server/admin/guard';
import * as categories from '@/server/catalog/categories';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export type CategoryFormState = { ok?: boolean; message?: string; errors?: Record<string, string>; savedAt?: number };

export async function saveCategoryAction(_prev: CategoryFormState, formData: FormData): Promise<CategoryFormState> {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  const id = str(formData.get('id'));
  const input = {
    name: str(formData.get('name')),
    slug: str(formData.get('slug')),
    parentId: str(formData.get('parentId')),
    isActive: formData.get('isActive') === 'on',
    nonReturnable: formData.get('nonReturnable') === 'on',
  };
  if (!id) {
    const r = await categories.createCategory(input, user);
    if (!r.ok) return { ok: false, message: r.message ?? 'Please fix the highlighted fields.', errors: r.errors };
    redirect(`/admin/categories/${r.id}?created=1`);
  }
  const r = await categories.updateCategory(id, input, user);
  if (!r.ok) return { ok: false, message: r.message ?? 'Please fix the highlighted fields.', errors: r.errors };
  return { ok: true, message: 'Category saved.', savedAt: Date.now() };
}

export async function deleteCategoryAction(id: string) {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  const r = await categories.deleteCategory(str(id), user);
  if (!r.ok) return r;
  redirect('/admin/categories?deleted=1');
}

export async function setCategoryActiveAction(id: string, isActive: boolean) {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  return categories.setCategoryActive(str(id), Boolean(isActive), user);
}

export async function reorderCategoriesAction(parentId: string | null, orderedIds: string[]) {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  if (!Array.isArray(orderedIds) || orderedIds.length > 500) return { ok: false as const, message: 'Invalid order.' };
  return categories.reorderCategories(parentId ? str(parentId) : null, orderedIds.map(str), user);
}

export async function requestCategoryUploadAction(id: string) {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  return categories.requestCategoryUpload(str(id));
}

export async function attachCategoryImageAction(id: string, uploaded: { publicId: string; version: number | string; signature: string }) {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  return categories.attachCategoryImage(str(id), uploaded, user);
}

export async function removeCategoryImageAction(id: string) {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  return categories.removeCategoryImage(str(id), user);
}
