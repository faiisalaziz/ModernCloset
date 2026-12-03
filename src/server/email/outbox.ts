// The email outbox. Code never sends email directly:
//   1. queueEmail(tx, …) inside the same transaction as the event (order paid, shipped…). The unique
//      (eventKey, recipient) means a repeated event queues nothing new, so nothing is sent twice.
//   2. kickEmails() after the transaction: tries to send right away, in the background after the
//      response (Next's `after`), so a slow or broken provider never delays or breaks checkout.
//   3. The `send-emails` job (every minute) sends anything still due, with backoff, and marks an
//      email FAILED after MAX_ATTEMPTS. Rows are claimed with FOR UPDATE SKIP LOCKED + lockedUntil,
//      and the outbox id is the provider's idempotency key, so overlapping senders can't double-send.

import { render, toPlainText } from '@react-email/components';
import type { ReactElement } from 'react';
import { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { siteUrl } from '@/lib/site';
import { logAudit } from '@/server/audit';
import { getSettings } from '@/server/settings';
import { getEmailService } from './index';
import { decryptProps, encryptProps } from './secret-props';
import { TEMPLATES, type TemplateName, type TemplateProps } from './templates';
import type { BrandInfo } from './templates/layout';
import { EmailSendError } from './types';

type Client = Prisma.TransactionClient | typeof db;

/** Minutes to wait after attempt 1, 2, 3… Attempt MAX_ATTEMPTS failing marks the email FAILED. */
export const BACKOFF_MINUTES = [1, 5, 15, 60, 180, 360];
export const MAX_ATTEMPTS = BACKOFF_MINUTES.length + 1;
const LOCK_MS = 2 * 60_000;

export async function brandInfo(): Promise<BrandInfo> {
  const settings = await getSettings();
  return { name: settings['business.name'] || 'Modern Closet', siteUrl: siteUrl(), supportEmail: process.env.EMAIL_REPLY_TO || null };
}

/** Subject, HTML and plain text for a template. */
export async function renderEmail<N extends TemplateName>(name: N, props: TemplateProps<N>, brand?: BrandInfo) {
  const b = brand ?? (await brandInfo());
  const t = TEMPLATES[name] as unknown as { subject: (p: unknown, b: BrandInfo) => string; body: (p: unknown, b: BrandInfo) => ReactElement };
  const element = t.body(props, b);
  const html = await render(element);
  const text = toPlainText(html);
  return { subject: t.subject(props, b), html, text };
}

export type QueueInput<N extends TemplateName> = {
  /** What happened, unique per email: "order.confirmed:WEB-2026-000123". */
  event: string;
  template: N;
  to: string;
  props: TemplateProps<N>;
  /** Earliest send time (default now). */
  at?: Date;
};

/** Queues one email. Returns false when this (event, recipient) was already queued. */
export async function queueEmail<N extends TemplateName>(client: Client, input: QueueInput<N>): Promise<boolean> {
  const recipient = input.to.trim().toLowerCase();
  if (!recipient.includes('@') || recipient.endsWith('.invalid')) return false; // deleted accounts
  const t = TEMPLATES[input.template] as unknown as { secret?: boolean; subject: (p: unknown, b: BrandInfo) => string };
  const subject = t.subject(input.props, await brandInfo());
  const { count } = await client.emailLog.createMany({
    data: [
      {
        eventKey: input.event.slice(0, 200),
        template: input.template,
        recipient,
        subject: subject.slice(0, 300),
        props: t.secret ? undefined : (input.props as Prisma.InputJsonValue),
        propsEncrypted: t.secret ? encryptProps(input.props) : null,
        nextAttemptAt: input.at ?? new Date(),
      },
    ],
    skipDuplicates: true,
  });
  return count === 1;
}

/** Who gets store alerts: the "Alert emails" setting, or else every active ADMIN. */
export async function adminRecipients(client: Client = db): Promise<string[]> {
  const configured = (await getSettings())['email.alertRecipients'];
  if (configured.length) return configured;
  const admins = await client.user.findMany({ where: { role: 'ADMIN', isBlocked: false, deletedAt: null }, select: { email: true } });
  return admins.map((a) => a.email);
}

export async function queueAdminAlert<N extends 'adminNewOrder' | 'adminLowStock' | 'adminPaymentIssue' | 'adminNewReturn' | 'adminContactMessage'>(client: Client, input: Omit<QueueInput<N>, 'to'>): Promise<number> {
  let n = 0;
  for (const to of await adminRecipients(client)) if (await queueEmail(client, { ...input, to })) n++;
  return n;
}

// ───────── Sending ─────────

export type SendCounts = { sent: number; retried: number; failed: number };

const utcSql = (d: Date) => d.toISOString().slice(0, 23).replace('T', ' ');

/** Claims due emails (QUEUED and due, or SENDING with an expired lock) so no other sender takes them. */
async function claim(limit: number, now: Date, ids?: string[]) {
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "EmailLog"
      WHERE (("status" = 'QUEUED' AND "nextAttemptAt" <= ${utcSql(now)}::timestamp)
          OR ("status" = 'SENDING' AND "lockedUntil" < ${utcSql(now)}::timestamp))
        ${ids ? Prisma.sql`AND "id" = ANY(${ids}::text[])` : Prisma.empty}
      ORDER BY "nextAttemptAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED`;
    if (!rows.length) return [];
    await tx.emailLog.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { status: 'SENDING', lockedUntil: new Date(now.getTime() + LOCK_MS), attempts: { increment: 1 } },
    });
    return tx.emailLog.findMany({ where: { id: { in: rows.map((r) => r.id) } } });
  });
}

/** Sends due emails. Never throws for a provider problem: each email is retried or marked FAILED. */
export async function sendDueEmails(opts: { limit?: number; now?: Date; ids?: string[] } = {}): Promise<SendCounts> {
  const now = opts.now ?? new Date();
  const counts: SendCounts = { sent: 0, retried: 0, failed: 0 };
  const rows = await claim(opts.limit ?? 25, now, opts.ids);
  if (!rows.length) return counts;
  const brand = await brandInfo();
  const service = getEmailService();

  for (const row of rows) {
    try {
      const props = row.propsEncrypted ? decryptProps(row.propsEncrypted) : row.props;
      if (props === null || props === undefined) throw new EmailSendError('The email data is missing.', true);
      const { subject, html, text } = await renderEmail(row.template as TemplateName, props as never, brand);
      const result = await service.send({ to: row.recipient, subject, html, text, idempotencyKey: row.id });
      await db.emailLog.update({
        where: { id: row.id },
        // Sent: the data (and any secret link) is no longer needed.
        data: { status: 'SENT', sentAt: new Date(), lockedUntil: null, lastError: null, providerId: (result && result.id) || null, props: Prisma.DbNull, propsEncrypted: null, subject },
      });
      counts.sent++;
    } catch (e) {
      const permanent = e instanceof EmailSendError && e.permanent;
      const message = (e instanceof Error ? e.message : 'Unknown error').slice(0, 500);
      if (permanent || row.attempts >= MAX_ATTEMPTS) {
        await db.emailLog.update({ where: { id: row.id }, data: { status: 'FAILED', failedAt: new Date(), lockedUntil: null, lastError: message } });
        console.error(`[email] gave up on ${row.template} to ${row.recipient} after ${row.attempts} attempt(s): ${message}`);
        counts.failed++;
      } else {
        const wait = BACKOFF_MINUTES[Math.min(row.attempts, BACKOFF_MINUTES.length) - 1]!;
        await db.emailLog.update({ where: { id: row.id }, data: { status: 'QUEUED', lockedUntil: null, lastError: message, nextAttemptAt: new Date(now.getTime() + wait * 60_000) } });
        counts.retried++;
      }
    }
  }
  return counts;
}

/**
 * Try to send what's due now, without making the caller wait or fail. Inside a request it runs
 * after the response is sent; outside one (scripts, tests) it runs inline. Errors are only logged:
 * the `send-emails` job picks up anything left.
 */
export async function kickEmails(): Promise<void> {
  const run = () =>
    sendDueEmails({ limit: 10 }).then(
      () => undefined,
      (e) => console.error('[email] background send failed (will retry):', e instanceof Error ? e.message : e),
    );
  try {
    const { after } = await import('next/server');
    after(run);
  } catch {
    await run();
  }
}

/** Admin: send a FAILED email again (keeps its log; audited). */
export async function retryEmail(actor: { id: string }, id: string): Promise<{ ok: boolean; message: string }> {
  const row = await db.emailLog.findUnique({ where: { id } });
  if (!row) return { ok: false, message: 'Email not found.' };
  if (row.status !== 'FAILED') return { ok: false, message: 'Only failed emails can be retried.' };
  if (row.props === null && !row.propsEncrypted) return { ok: false, message: 'This email’s data was cleared, so it can’t be re-sent.' };
  await db.$transaction(async (tx) => {
    await tx.emailLog.update({ where: { id }, data: { status: 'QUEUED', attempts: 0, nextAttemptAt: new Date(), failedAt: null } });
    await logAudit({ actor, action: 'email.retry', entity: 'EmailLog', entityId: id, before: { status: row.status, attempts: row.attempts, lastError: row.lastError }, after: { status: 'QUEUED' }, tx });
  });
  await kickEmails();
  return { ok: true, message: 'Queued again.' };
}
