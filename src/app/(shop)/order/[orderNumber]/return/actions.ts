'use server';

import { getCurrentUser } from '@/server/auth/session';
import { createReturnRequest, requestReturnUpload } from '@/server/returns/returns';

// Customers (owner logged in, or a guest with the order's secret link). The services check ownership
// and every return rule; these only pass who is asking.

async function viewer(token: unknown) {
  const user = await getCurrentUser();
  return { userId: user?.id ?? null, token: typeof token === 'string' && token ? token : null };
}

export async function requestReturnUploadAction(orderNumber: string, token: string | null) {
  if (typeof orderNumber !== 'string') return { ok: false as const, message: 'Invalid request.' };
  return requestReturnUpload(orderNumber, await viewer(token));
}

export async function createReturnAction(token: string | null, body: unknown) {
  return createReturnRequest(await viewer(token), body);
}
