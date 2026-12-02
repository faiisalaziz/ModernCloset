'use server';

import { redirect } from 'next/navigation';
import { guardAction, isDenied } from '@/server/admin/guard';
import * as guides from '@/server/catalog/size-guides';

export async function saveSizeGuideAction(id: string | null, input: { name: string; categoryId: string; table: { columns: string[]; rows: string[][] } }) {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  const r = await guides.saveSizeGuide(typeof id === 'string' && id ? id : null, input, user);
  if (r.ok && !id) redirect(`/admin/size-guides/${r.id}?created=1`);
  return r;
}

export async function deleteSizeGuideAction(id: string) {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  const r = await guides.deleteSizeGuide(String(id), user);
  if (!r.ok) return r;
  redirect('/admin/size-guides?deleted=1');
}
