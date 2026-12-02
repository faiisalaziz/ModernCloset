'use server';

import { headers } from 'next/headers';
import { clientIp } from '@/server/auth/rate-limit';
import { trackOrder, type TrackResult } from '@/server/account/track';

export async function trackOrderAction(_prev: TrackResult | null, fd: FormData): Promise<TrackResult> {
  const h = await headers();
  const values = { orderNumber: String(fd.get('orderNumber') ?? ''), contact: String(fd.get('contact') ?? '') };
  const r = await trackOrder(values, clientIp(h));
  return r.ok ? r : { ...r, values }; // refill the form after an error
}
