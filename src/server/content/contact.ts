// Contact form, newsletter sign-ups and the admin Messages inbox.
// Spam protection: rate limits per IP and per email, a honeypot field, strict lengths.
// The sender never gets an automatic email (it could be used to mail someone else's address);
// the admins get an alert through the outbox.

import { createHmac } from 'node:crypto';
import { z } from 'zod';
import type { ContactStatus } from '@/generated/prisma/client';
import { toCsv, type CsvCell } from '@/lib/csv';
import { db } from '@/lib/db';
import { siteUrl } from '@/lib/site';
import { contactSchema, HONEYPOT_FIELD, NEWSLETTER_CONSENT, newsletterSchema, topicLabel } from '@/lib/contact/rules';
import { logAudit } from '@/server/audit';
import { enforceLimits, LIMITS, RateLimitError } from '@/server/auth/rate-limit';
import { kickEmails, queueAdminAlert } from '@/server/email/outbox';

/** Keyed hash of an IP: enough to spot abuse, useless if the table leaks. */
export function hashIp(ip: string): string | null {
  const secret = process.env.AUTH_SECRET;
  if (!secret || ip === 'unknown') return null;
  return createHmac('sha256', secret).update(`ip:${ip}`).digest('hex').slice(0, 32);
}

export type FormResult = { ok: true; message: string } | { ok: false; message: string; errors?: Record<string, string> };

const firstErrors = (e: z.ZodError) => {
  const errors: Record<string, string> = {};
  for (const i of e.issues) errors[String(i.path[0] ?? 'form')] ??= i.message;
  return errors;
};

export const CONTACT_THANKS = 'Thanks, we’ve got your message. We usually reply within one working day.';

export async function submitContact(raw: Record<string, unknown>, ctx: { ip: string; userId?: string | null; now?: Date }): Promise<FormResult> {
  const parsed = contactSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: 'Please fix the highlighted fields.', errors: firstErrors(parsed.error) };
  const v = parsed.data;
  try {
    await enforceLimits(LIMITS.contactIp(ctx.ip), LIMITS.contactEmail(v.email));
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, message: 'You’ve sent several messages already. Please try again in an hour, or email us.' };
    throw e;
  }
  // A bot filled the hidden field: look successful, keep nothing.
  if (v[HONEYPOT_FIELD]) return { ok: true, message: CONTACT_THANKS };

  await db.$transaction(async (tx) => {
    const m = await tx.contactMessage.create({
      data: { name: v.name, email: v.email, phone: v.phone, topic: v.topic, orderNumber: v.orderNumber, message: v.message, userId: ctx.userId ?? null, ipHash: hashIp(ctx.ip) },
    });
    await queueAdminAlert(tx, {
      event: `contact:${m.id}`,
      template: 'adminContactMessage',
      props: {
        topic: topicLabel(v.topic),
        name: v.name,
        email: v.email,
        orderNumber: v.orderNumber,
        excerpt: v.message.length > 600 ? `${v.message.slice(0, 600)}…` : v.message,
        adminLink: `${siteUrl()}/admin/messages?status=NEW`,
      },
    });
  });
  await kickEmails();
  return { ok: true, message: CONTACT_THANKS };
}

export const NEWSLETTER_THANKS = 'You’re on the list.';

/**
 * Stores a sign-up with the exact consent wording. Same reply whether or not the address was already
 * there (no way to test which emails are signed up). Signing up again after opting out re-subscribes.
 */
export async function subscribeNewsletter(raw: Record<string, unknown>, ctx: { ip: string; now?: Date }): Promise<FormResult> {
  const parsed = newsletterSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Enter a valid email address.' };
  try {
    await enforceLimits(LIMITS.newsletterIp(ctx.ip));
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, message: 'Too many attempts. Please try again later.' };
    throw e;
  }
  if (parsed.data[HONEYPOT_FIELD]) return { ok: true, message: NEWSLETTER_THANKS };
  const now = ctx.now ?? new Date();
  const { email, source } = parsed.data;
  const consent = { consentText: NEWSLETTER_CONSENT, consentAt: now, source, ipHash: hashIp(ctx.ip) };
  await db.newsletterSignup.upsert({
    where: { email },
    create: { email, ...consent },
    // Only an opted-out address is re-armed; an active one keeps its original consent.
    update: {},
  });
  await db.newsletterSignup.updateMany({ where: { email, unsubscribedAt: { not: null } }, data: { ...consent, unsubscribedAt: null } });
  return { ok: true, message: NEWSLETTER_THANKS };
}

// ───────── Admin ─────────

export const CONTACT_STATUSES: ContactStatus[] = ['NEW', 'HANDLED'];
export const MESSAGES_PAGE_SIZE = 25;

export async function listMessages(status: ContactStatus, page: number) {
  const where = { status };
  const [rows, total, grouped] = await Promise.all([
    db.contactMessage.findMany({
      where,
      orderBy: { createdAt: status === 'NEW' ? 'asc' : 'desc' },
      skip: (page - 1) * MESSAGES_PAGE_SIZE,
      take: MESSAGES_PAGE_SIZE,
      include: { handledBy: { select: { name: true, email: true } }, user: { select: { id: true } } },
    }),
    db.contactMessage.count({ where }),
    db.contactMessage.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  const counts = Object.fromEntries(grouped.map((g) => [g.status, g._count._all])) as Partial<Record<ContactStatus, number>>;
  return { rows, total, counts };
}

const markSchema = z.strictObject({ id: z.string().min(1).max(40), handled: z.boolean() });

/** Marks a message handled (or back to new). Audited without the message text. */
export async function setMessageHandled(actor: { id: string }, raw: unknown, now = new Date()): Promise<FormResult> {
  const parsed = markSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: 'Invalid request.' };
  const { id, handled } = parsed.data;
  return db.$transaction(async (tx) => {
    const before = await tx.contactMessage.findUnique({ where: { id }, select: { status: true } });
    if (!before) return { ok: false, message: 'That message no longer exists.' };
    const status: ContactStatus = handled ? 'HANDLED' : 'NEW';
    if (before.status === status) return { ok: true, message: 'Already done.' };
    await tx.contactMessage.update({
      where: { id },
      data: handled ? { status, handledAt: now, handledById: actor.id } : { status, handledAt: null, handledById: null },
    });
    await logAudit({ tx, actor, action: handled ? 'contact.handle' : 'contact.reopen', entity: 'ContactMessage', entityId: id, before: { status: before.status }, after: { status } });
    return { ok: true, message: handled ? 'Marked as handled.' : 'Moved back to new.' };
  });
}

/** Housekeeping: handled messages are kept 180 days. */
export const MESSAGE_RETENTION_DAYS = 180;
export async function deleteOldMessages(now = new Date()) {
  const cutoff = new Date(now.getTime() - MESSAGE_RETENTION_DAYS * 86_400_000);
  return (await db.contactMessage.deleteMany({ where: { status: 'HANDLED', handledAt: { lt: cutoff } } })).count;
}

// ───────── Newsletter (admin) ─────────

export const SIGNUPS_PAGE_SIZE = 50;
export async function listSignups(page: number) {
  const where = { unsubscribedAt: null };
  const [rows, total] = await Promise.all([
    db.newsletterSignup.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * SIGNUPS_PAGE_SIZE, take: SIGNUPS_PAGE_SIZE }),
    db.newsletterSignup.count({ where }),
  ]);
  return { rows, total };
}

const istStamp = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

/** Every active sign-up as CSV (email, consent time and wording). Audited: it is personal data. */
export async function exportSignupsCsv(actor: { id: string }): Promise<string> {
  const rows = await db.newsletterSignup.findMany({ where: { unsubscribedAt: null }, orderBy: { createdAt: 'asc' }, select: { email: true, consentAt: true, source: true, consentText: true } });
  await logAudit({ actor, action: 'newsletter.export', entity: 'NewsletterSignup', entityId: 'export', after: { rows: rows.length } });
  const header: CsvCell[] = ['Email', 'Signed up (IST)', 'Where', 'Agreed to'];
  return toCsv([header, ...rows.map((r): CsvCell[] => [r.email, istStamp.format(r.consentAt), r.source, r.consentText])]);
}

/** Someone asked to be removed: deleted outright (nothing else references a sign-up). */
export async function removeSignup(actor: { id: string }, raw: unknown): Promise<FormResult> {
  const parsed = z.strictObject({ id: z.string().min(1).max(40) }).safeParse(raw);
  if (!parsed.success) return { ok: false, message: 'Invalid request.' };
  return db.$transaction(async (tx) => {
    const row = await tx.newsletterSignup.findUnique({ where: { id: parsed.data.id }, select: { id: true, source: true, consentAt: true } });
    if (!row) return { ok: false, message: 'Already removed.' };
    await tx.newsletterSignup.delete({ where: { id: row.id } });
    // The address itself is not kept in the audit log.
    await logAudit({ tx, actor, action: 'newsletter.remove', entity: 'NewsletterSignup', entityId: row.id, before: { source: row.source, consentAt: row.consentAt } });
    return { ok: true, message: 'Removed from the list.' };
  });
}
