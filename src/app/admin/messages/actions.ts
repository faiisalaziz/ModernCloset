'use server';

import { revalidatePath } from 'next/cache';
import { guardAction, isDenied } from '@/server/admin/guard';
import { removeSignup, setMessageHandled } from '@/server/content/contact';

export type SimpleState = { ok?: boolean; message?: string; at?: number };

export async function setHandledAction(_prev: SimpleState, fd: FormData): Promise<SimpleState> {
  const user = await guardAction('messages.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const r = await setMessageHandled(user, { id: String(fd.get('id') ?? ''), handled: fd.get('handled') === 'true' });
  if (r.ok) revalidatePath('/admin/messages');
  return { ok: r.ok, message: r.message, at: Date.now() };
}

export async function removeSignupAction(id: string): Promise<{ ok: boolean; message: string }> {
  const user = await guardAction('customers.export');
  if (isDenied(user)) return user;
  const r = await removeSignup(user, { id });
  if (r.ok) revalidatePath('/admin/newsletter');
  return { ok: r.ok, message: r.message };
}
