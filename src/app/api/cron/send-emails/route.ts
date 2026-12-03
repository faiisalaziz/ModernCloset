import type { NextRequest } from 'next/server';
import { cronRoute } from '@/server/jobs/http';

/** Every minute: send queued emails and due retries. Needs the CRON_SECRET. */
export function GET(request: NextRequest) {
  return cronRoute(request, 'send-emails');
}
