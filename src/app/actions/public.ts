'use server';

// Public form actions (contact, newsletter). Server actions only accept same-origin posts (Next checks
// Origin against Host), every input is re-validated with Zod in the service, and each is rate-limited.

import { headers } from 'next/headers';
import { HONEYPOT_FIELD } from '@/lib/contact/rules';
import { clientIp } from '@/server/auth/rate-limit';
import { getCurrentUser } from '@/server/auth/session';
import { submitContact, subscribeNewsletter } from '@/server/content/contact';

export type ContactValues = { name: string; email: string; phone: string; topic: string; orderNumber: string; message: string };
export type ContactState = { ok?: boolean; message?: string; errors?: Record<string, string>; values?: ContactValues };

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === 'string' ? v : '';
};

export async function contactAction(_prev: ContactState, fd: FormData): Promise<ContactState> {
  const values: ContactValues = {
    name: str(fd, 'name'),
    email: str(fd, 'email'),
    phone: str(fd, 'phone'),
    topic: str(fd, 'topic'),
    orderNumber: str(fd, 'orderNumber'),
    message: str(fd, 'message'),
  };
  const user = await getCurrentUser();
  const r = await submitContact({ ...values, [HONEYPOT_FIELD]: str(fd, HONEYPOT_FIELD) || undefined }, { ip: clientIp(await headers()), userId: user?.id ?? null });
  return r.ok ? { ok: true, message: r.message } : { ok: false, message: r.message, errors: r.errors, values };
}

export type NewsletterState = { ok?: boolean; message?: string; email?: string };

export async function newsletterAction(_prev: NewsletterState, fd: FormData): Promise<NewsletterState> {
  const email = str(fd, 'email');
  const source = str(fd, 'source') === 'footer' ? 'footer' : 'home';
  const r = await subscribeNewsletter({ email, source, [HONEYPOT_FIELD]: str(fd, HONEYPOT_FIELD) || undefined }, { ip: clientIp(await headers()) });
  return r.ok ? { ok: true, message: r.message } : { ok: false, message: r.message, email };
}
