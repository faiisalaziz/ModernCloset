'use server';

import { headers } from 'next/headers';
import { clientIp } from '@/server/auth/rate-limit';
import { getCurrentUser } from '@/server/auth/session';
import { requestBackInStock, type BackInStockResult } from '@/server/shop/back-in-stock';

/** "Notify me when back in stock". Validation and rules live in src/server/shop/back-in-stock.ts. */
export async function notifyMeAction(_prev: BackInStockResult | null, formData: FormData): Promise<BackInStockResult> {
  const [h, user] = await Promise.all([headers(), getCurrentUser()]);
  return requestBackInStock(
    { variantId: formData.get('variantId'), email: formData.get('email') },
    { ip: clientIp(h), userId: user?.id ?? null },
  );
}
