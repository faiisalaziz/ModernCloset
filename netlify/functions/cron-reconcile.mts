// Netlify Scheduled Function: runs the "reconcile" job every 30 minutes (checks payments against Razorpay).
// Schedules are in UTC. Only the published production deploy runs them; test one with "Run now" in
// Netlify › Logs & metrics › Functions.
import { runCron } from '../lib/cron';

export default function scheduled() {
  return runCron('reconcile');
}

export const config = { schedule: '*/30 * * * *' };
