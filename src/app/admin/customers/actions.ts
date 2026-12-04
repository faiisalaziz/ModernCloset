'use server';

import { revalidatePath } from 'next/cache';
import { guardAction, isDenied } from '@/server/admin/guard';
import { setAccountBlocked } from '@/server/admin/customers';

export async function setBlockedAction(userId: string, blocked: boolean, reason: string): Promise<{ ok: boolean; message: string }> {
  const user = await guardAction('customers.block');
  if (isDenied(user)) return user;
  const r = await setAccountBlocked(user, { userId, blocked, reason });
  if (r.ok) revalidatePath('/admin/customers');
  return r;
}
