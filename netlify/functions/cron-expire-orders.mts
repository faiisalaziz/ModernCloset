// Netlify Scheduled Function: runs the "expire-orders" job every 10 minutes (releases stock held by unpaid orders).
// Schedules are in UTC. Only the published production deploy runs them; test one with "Run now" in
// Netlify › Logs & metrics › Functions.
import { runCron } from '../lib/cron';

export default function scheduled() {
  return runCron('expire-orders');
}

export const config = { schedule: '*/10 * * * *' };
