// Runs a background job, records it in JobRun (Admin › Jobs) and logs how many records it touched.
// Every job is safe to run twice at once (row locks, SKIP LOCKED, guarded status changes); this
// wrapper additionally avoids starting a second copy while one is still running.

import type { JobTrigger, Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { sendEmailsJob } from './emails';
import { expireUnpaidOrders } from './expire';
import { housekeeping } from './housekeeping';
import { reconcilePayments } from './reconcile';

export type JobCounts = Record<string, number>;

export const JOBS = {
  'expire-orders': {
    label: 'Expire unpaid orders',
    schedule: 'Every 5 minutes',
    description: 'Checks Razorpay first; marks paid if a payment went through, otherwise cancels and releases the held stock.',
    run: () => expireUnpaidOrders(),
  },
  reconcile: {
    label: 'Reconcile payments',
    schedule: 'Every 30 minutes',
    description: 'Fixes orders Razorpay shows as paid but we still have as unpaid, and reports paid orders Razorpay doesn’t confirm.',
    run: () => reconcilePayments(),
  },
  'send-emails': {
    label: 'Send emails',
    schedule: 'Every minute',
    description: 'Sends queued emails and retries failed ones with backoff (gives up after 7 attempts), and queues back-in-stock emails.',
    run: () => sendEmailsJob(),
  },
  housekeeping: {
    label: 'Housekeeping',
    schedule: 'Daily, 03:00 India time',
    description: 'Deletes guest carts older than 30 days, expired login tokens, webhook records older than 90 days and old job logs.',
    run: () => housekeeping(),
  },
} satisfies Record<string, { label: string; schedule: string; description: string; run: () => Promise<JobCounts> }>;

export type JobName = keyof typeof JOBS;
export const JOB_NAMES = Object.keys(JOBS) as JobName[];
export const isJobName = (s: string): s is JobName => (JOB_NAMES as string[]).includes(s);

/** A run that started this long ago and never finished is treated as crashed. */
const STALE_MS = 10 * 60_000;

export type JobResult = { ok: true; runId: string; counts: JobCounts } | { ok: false; runId?: string; skipped?: true; error: string };

export async function runJob(name: JobName, trigger: JobTrigger): Promise<JobResult> {
  const now = new Date();
  // Start under a transaction-scoped advisory lock, so two starts can't both slip past the check.
  const start = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`job:${name}`}))`;
    const running = await tx.jobRun.findFirst({ where: { job: name, finishedAt: null, startedAt: { gt: new Date(now.getTime() - STALE_MS) } } });
    if (running) return null;
    return tx.jobRun.create({ data: { job: name, trigger, startedAt: now } });
  });
  if (!start) {
    console.info(`[jobs] ${name}: skipped, another run is still in progress`);
    return { ok: false, skipped: true, error: 'Already running.' };
  }

  try {
    const counts = await JOBS[name].run();
    await db.jobRun.update({ where: { id: start.id }, data: { finishedAt: new Date(), ok: true, counts: counts as Prisma.InputJsonValue } });
    console.info(`[jobs] ${name} (${trigger.toLowerCase()}) done:`, JSON.stringify(counts));
    return { ok: true, runId: start.id, counts };
  } catch (e) {
    const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    await db.jobRun.update({ where: { id: start.id }, data: { finishedAt: new Date(), ok: false, error } });
    console.error(`[jobs] ${name} (${trigger.toLowerCase()}) failed:`, error);
    return { ok: false, runId: start.id, error };
  }
}
