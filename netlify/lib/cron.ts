// Shared by the Netlify Scheduled Functions in netlify/functions/: each one only calls the app's own cron
// route on the live site, with the CRON_SECRET (the route checks it, then runs the job; see
// src/server/jobs/http.ts). Scheduled functions stop after 30 s, so we wait at most 25 s; a job that
// is still running then carries on in the app's own function.

export type CronJob = 'send-emails' | 'expire-orders' | 'reconcile' | 'housekeeping';

type Env = Record<string, string | undefined>;

/** The request a scheduled function sends: the live site's route plus the secret header. */
export function cronRequest(job: CronJob, env: Env): { url: string; headers: Record<string, string> } | { error: string } {
  // APP_URL is the public address (https://moderncloset.in); URL is Netlify's own name for the main site address.
  const base = (env.APP_URL || env.URL || '').replace(/\/$/, '');
  const secret = env.CRON_SECRET ?? '';
  if (!/^https:\/\//.test(base)) return { error: 'APP_URL (or Netlify URL) is not set to an https address.' };
  if (secret.length < 16) return { error: 'CRON_SECRET is missing or too short.' };
  return { url: `${base}/api/cron/${job}`, headers: { Authorization: `Bearer ${secret}` } };
}

/** Calls the job's route and reports the result in the function log (never the secret). */
export async function runCron(job: CronJob, env: Env = process.env, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const request = cronRequest(job, env);
  if ('error' in request) {
    console.error(`cron ${job}: ${request.error}`);
    return new Response(null, { status: 500 });
  }
  try {
    const res = await fetchImpl(request.url, { headers: request.headers, signal: AbortSignal.timeout(25_000) });
    const body = await res.text().catch(() => '');
    console.log(`cron ${job}: HTTP ${res.status} ${body.slice(0, 300)}`);
    return new Response(null, { status: res.ok ? 200 : 500 });
  } catch (e) {
    console.error(`cron ${job}: ${e instanceof Error ? e.message : 'request failed'}`);
    return new Response(null, { status: 500 });
  }
}
