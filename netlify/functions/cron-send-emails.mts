// Netlify Scheduled Function: runs the "send-emails" job every 5 minutes (new emails are normally sent straight away; this is the safety net and the retry).
// Schedules are in UTC. Only the published production deploy runs them; test one with "Run now" in
// Netlify › Logs & metrics › Functions.
import { runCron } from '../lib/cron';

export default function scheduled() {
  return runCron('send-emails');
}

export const config = { schedule: '*/5 * * * *' };
