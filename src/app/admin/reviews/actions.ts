'use server';

import { revalidatePath } from 'next/cache';
import { guardAction, isDenied } from '@/server/admin/guard';
import { moderateReview } from '@/server/reviews/reviews';

export type ModerateState = { ok?: boolean; message?: string; at?: number };

export async function moderateReviewAction(_prev: ModerateState, fd: FormData): Promise<ModerateState> {
  const user = await guardAction('reviews.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const get = (k: string) => (typeof fd.get(k) === 'string' ? (fd.get(k) as string) : undefined);
  const r = await moderateReview(user, { id: get('id'), action: get('action'), reason: get('reason') });
  if (r.ok) revalidatePath('/admin/reviews');
  return { ok: r.ok, message: r.message, at: Date.now() };
}
