// Netlify Scheduled Function: runs the "housekeeping" job daily at 21:30 UTC = 03:00 India time (old carts, tokens, logs).
// Schedules are in UTC. Only the published production deploy runs them; test one with "Run now" in
// Netlify › Logs & metrics › Functions.
import { runCron } from '../lib/cron';

export default function scheduled() {
  return runCron('housekeeping');
}

export const config = { schedule: '30 21 * * *' };
