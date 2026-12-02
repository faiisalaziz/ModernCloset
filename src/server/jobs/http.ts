import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { runJob, type JobName } from './run';

/**
 * Scheduled calls must carry the CRON_SECRET: "Authorization: Bearer <secret>" (what Vercel Cron sends)
 * or "x-cron-secret: <secret>" (for schedulers like cron-job.org).
 */
export function cronAuthorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const bearer = request.headers.get('authorization');
  const given = bearer?.startsWith('Bearer ') ? bearer.slice(7) : (request.headers.get('x-cron-secret') ?? '');
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function cronRoute(request: NextRequest, job: JobName) {
  if (!cronAuthorized(request)) return NextResponse.json({ ok: false }, { status: 401 });
  const r = await runJob(job, 'CRON');
  // 200 even when skipped (another run is going): nothing for the scheduler to retry.
  return NextResponse.json(r, { status: r.ok || ('skipped' in r && r.skipped) ? 200 : 500, headers: { 'Cache-Control': 'no-store' } });
}
