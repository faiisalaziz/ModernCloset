import type { NextRequest } from 'next/server';
import { cronRoute } from '@/server/jobs/http';

/** Every 5 minutes: expire unpaid orders (asking Razorpay first). Needs the CRON_SECRET. */
export function GET(request: NextRequest) {
  return cronRoute(request, 'expire-orders');
}
