'use server';

import { getCurrentUser } from '@/server/auth/session';
import { submitReview } from '@/server/reviews/reviews';

/** Write or edit a review. The service checks the customer received the product. */
export async function submitReviewAction(body: unknown) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, status: 401, message: 'Please log in to write a review.' };
  return submitReview(user, body);
}
