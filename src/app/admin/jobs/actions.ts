'use server';

import { revalidatePath } from 'next/cache';
import { guardAction, isDenied } from '@/server/admin/guard';
import { logAudit } from '@/server/audit';
import { isJobName, runJob } from '@/server/jobs/run';

export type RunNowState = { ok?: boolean; message?: string; at?: number };

/** "Run now" on Admin › Jobs (ADMIN only). The run itself is recorded in JobRun; who pressed it in the audit log. */
export async function runJobNowAction(_prev: RunNowState, formData: FormData): Promise<RunNowState> {
  const actor = await guardAction('jobs.manage');
  if (isDenied(actor)) return { ok: false, message: actor.message, at: Date.now() };
  const job = String(formData.get('job') ?? '');
  if (!isJobName(job)) return { ok: false, message: 'Unknown job.', at: Date.now() };

  const r = await runJob(job, 'MANUAL');
  await logAudit({ actor, action: 'job.run', entity: 'JobRun', entityId: r.runId ?? job, after: { job, ok: r.ok, ...(r.ok ? { counts: r.counts } : { error: r.error }) } });
  revalidatePath('/admin/jobs');
  if (r.ok) {
    const touched = Object.entries(r.counts)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${n} ${k}`)
      .join(', ');
    return { ok: true, message: touched ? `Done: ${touched}.` : 'Done: nothing needed doing.', at: Date.now() };
  }
  return { ok: false, message: r.error === 'Already running.' ? 'This job is already running. Try again in a minute.' : `Failed: ${r.error}`, at: Date.now() };
}
