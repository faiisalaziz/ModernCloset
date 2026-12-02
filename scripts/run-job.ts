// npm run job:expire-orders | job:reconcile | job:housekeeping
// Runs a background job once from the command line (same code and logging as the scheduled run).
import 'dotenv/config';
import { db } from '../src/lib/db';
import { isJobName, JOB_NAMES, runJob } from '../src/server/jobs/run';

const name = process.argv[2] ?? '';
if (!isJobName(name)) {
  console.error(`Usage: tsx scripts/run-job.ts <${JOB_NAMES.join('|')}>`);
  process.exit(1);
}
const r = await runJob(name, 'SCRIPT');
console.log(JSON.stringify(r, null, 2));
await db.$disconnect();
process.exit(r.ok ? 0 : 1);
