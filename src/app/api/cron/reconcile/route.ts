import type { NextRequest } from 'next/server';
import { cronRoute } from '@/server/jobs/http';

/** Every 30 minutes: reconcile our orders with Razorpay. Needs the CRON_SECRET. */
export function GET(request: NextRequest) {
  return cronRoute(request, 'reconcile');
}
