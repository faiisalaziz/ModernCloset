'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { guardAction, isDenied } from '@/server/admin/guard';
import { retryEmail } from '@/server/email/outbox';

/** Queue a FAILED email again (audited). */
export async function retryEmailAction(formData: FormData): Promise<void> {
  const user = await guardAction('emails.manage');
  if (isDenied(user)) return;
  const id = z.string().trim().min(1).max(40).safeParse(formData.get('id'));
  if (!id.success) return;
  await retryEmail(user, id.data);
  revalidatePath('/admin/emails');
}
