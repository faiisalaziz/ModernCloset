import type { NextRequest } from 'next/server';
import { cronRoute } from '@/server/jobs/http';

/** Daily: delete old guest carts, expired tokens, old webhook records and job logs. Needs the CRON_SECRET. */
export function GET(request: NextRequest) {
  return cronRoute(request, 'housekeeping');
}
