import type { Metadata } from 'next';
import { db } from '@/lib/db';
import { requirePermission } from '@/server/auth/session';
import { JOB_NAMES, JOBS } from '@/server/jobs/run';
import styles from '../admin.module.css';
import { PageHeader } from '../PageHeader';
import { RunNowButton } from './RunNowButton';

export const metadata: Metadata = { title: 'Background jobs' };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium' });

function countsText(counts: unknown): string {
  if (!counts || typeof counts !== 'object') return '—';
  const parts = Object.entries(counts as Record<string, number>).map(([k, v]) => `${k}: ${v}`);
  return parts.length ? parts.join(' · ') : '—';
}

function duration(start: Date, end: Date | null) {
  if (!end) return 'running…';
  const ms = end.getTime() - start.getTime();
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export default async function JobsPage() {
  await requirePermission('jobs.manage', { redirect: true });
  const runs = await Promise.all(JOB_NAMES.map((job) => db.jobRun.findMany({ where: { job }, orderBy: { startedAt: 'desc' }, take: 10 })));
  const cronReady = !!process.env.CRON_SECRET && process.env.CRON_SECRET.length >= 16;

  return (
    <>
      <PageHeader
        title="Background jobs"
        description={
          cronReady
            ? 'These run on a schedule. “Run now” runs one immediately; it’s safe to run a job while another run is going.'
            : 'CRON_SECRET isn’t set, so scheduled calls are refused. Jobs only run when you press “Run now” or use npm run job:<name>.'
        }
      />
      <div className={styles.stack}>
        {JOB_NAMES.map((job, i) => {
          const def = JOBS[job];
          const history = runs[i]!;
          const last = history[0];
          const lastOk = history.find((r) => r.ok);
          return (
            <section key={job} className={styles.card} aria-labelledby={`job-${job}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div>
                  <h2 id={`job-${job}`} style={{ margin: 0, fontSize: 18 }}>
                    {def.label}
                  </h2>
                  <p className={styles.muted} style={{ margin: '4px 0 0', fontSize: 13 }}>
                    {def.schedule} · {def.description}
                  </p>
                </div>
                <RunNowButton job={job} label={def.label} />
              </div>

              <p style={{ margin: '14px 0 6px', fontSize: 14 }}>
                {last ? (
                  <>
                    Last run {when.format(last.startedAt)} ({last.trigger.toLowerCase()}, {duration(last.startedAt, last.finishedAt)}):{' '}
                    {last.ok === null ? <b>running</b> : last.ok ? <b style={{ color: '#146c2e' }}>OK</b> : <b style={{ color: '#b42318' }}>failed</b>} ·{' '}
                    {last.ok === false ? last.error : countsText(last.counts)}
                  </>
                ) : (
                  <span className={styles.muted}>Never run yet.</span>
                )}
              </p>
              {last && last.ok === false && lastOk && <p className={styles.muted} style={{ margin: 0, fontSize: 13 }}>Last success {when.format(lastOk.startedAt)}.</p>}

              {history.length > 1 && (
                <details style={{ marginTop: 8 }}>
                  <summary style={{ cursor: 'pointer', fontSize: 13 }}>Recent runs</summary>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13 }}>
                    {history.map((r) => (
                      <li key={r.id}>
                        {when.format(r.startedAt)} · {r.trigger.toLowerCase()} · {r.ok === null ? 'running' : r.ok ? 'OK' : 'failed'} · {r.ok === false ? r.error : countsText(r.counts)}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
