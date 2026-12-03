// Reviews: only a customer who has received the product can review it, once (editable). New and edited
// reviews wait for moderation; the product's rating totals are recalculated from approved reviews in the
// same transaction as every change, so cards and pages never disagree.

import type { Prisma, ReviewStatus } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { averageRating, fitSummary, reviewSchema, type Fit } from '@/lib/reviews/rules';
import { logAudit } from '@/server/audit';
import type { CurrentUser } from '@/server/auth/session';
import { revalidateCatalog } from '@/server/catalog/revalidate';
import { z } from 'zod';

type Tx = Prisma.TransactionClient;
type Client = Tx | typeof db;

/** The delivered purchase that lets this customer review the product (most recent), or null. */
export async function reviewablePurchase(client: Client, userId: string, productId: string) {
  return client.orderItem.findFirst({
    where: { variant: { productId }, order: { userId, kind: 'ORDER', deliveredAt: { not: null } } },
    orderBy: { order: { deliveredAt: 'desc' } },
    select: { id: true },
  });
}

/** Recomputes a product's approved-review totals (count and sum of stars). */
export async function refreshRating(tx: Tx, productId: string) {
  const agg = await tx.review.aggregate({ where: { productId, status: 'APPROVED' }, _count: { _all: true }, _sum: { rating: true } });
  await tx.product.update({ where: { id: productId }, data: { ratingCount: agg._count._all, ratingSum: agg._sum.rating ?? 0 } });
}

export type ReviewResult = { ok: true; message: string } | { ok: false; status: number; message: string; field?: string };

/** Writes or edits the customer's review of a product. It (re)enters moderation. */
export async function submitReview(user: Pick<CurrentUser, 'id'>, raw: unknown): Promise<ReviewResult> {
  const p = reviewSchema.safeParse(raw);
  if (!p.success) {
    const issue = p.error.issues[0];
    return { ok: false, status: 400, message: issue?.message ?? 'Invalid review.', field: issue?.path[0]?.toString() };
  }
  const input = p.data;
  const product = await db.product.findUnique({ where: { slug: input.productSlug }, select: { id: true, slug: true, status: true } });
  if (!product || product.status === 'DRAFT') return { ok: false, status: 404, message: 'Product not found.' };

  const r = await db.$transaction(async (tx): Promise<ReviewResult> => {
    const purchase = await reviewablePurchase(tx, user.id, product.id);
    if (!purchase) return { ok: false, status: 403, message: 'Only customers who have received this product can review it.' };
    const existing = await tx.review.findUnique({ where: { userId_productId: { userId: user.id, productId: product.id } } });
    const data = { rating: input.rating, title: input.title, body: input.body, fit: input.fit, status: 'PENDING' as const, hiddenReason: null, moderatedById: null, moderatedAt: null };
    if (existing) await tx.review.update({ where: { id: existing.id }, data });
    else await tx.review.create({ data: { ...data, productId: product.id, userId: user.id, orderItemId: purchase.id } });
    if (existing?.status === 'APPROVED') await refreshRating(tx, product.id); // an edit leaves the public totals until re-approved
    return { ok: true, message: existing ? 'Thanks! Your updated review will appear once it’s checked.' : 'Thanks! Your review will appear once it’s checked.' };
  });
  if (r.ok) revalidateCatalog([product.slug]);
  return r;
}

/** What the logged-in customer sees on the product page: can they review, and their own review. */
export async function myReviewState(userId: string | null, productId: string) {
  if (!userId) return { canReview: false, mine: null };
  const [purchase, mine] = await Promise.all([
    reviewablePurchase(db, userId, productId),
    db.review.findUnique({ where: { userId_productId: { userId, productId } }, select: { rating: true, title: true, body: true, fit: true, status: true, hiddenReason: true } }),
  ]);
  return { canReview: !!purchase, mine };
}

// ───────── Shown on the shop ─────────

export type ReviewSummary = {
  count: number;
  average: number | null;
  stars: Record<1 | 2 | 3 | 4 | 5, number>;
  fit: ReturnType<typeof fitSummary>;
};

export async function reviewSummary(productId: string): Promise<ReviewSummary> {
  const [byStars, byFit] = await Promise.all([
    db.review.groupBy({ by: ['rating'], where: { productId, status: 'APPROVED' }, _count: { _all: true } }),
    db.review.groupBy({ by: ['fit'], where: { productId, status: 'APPROVED', fit: { not: null } }, _count: { _all: true } }),
  ]);
  const stars = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as ReviewSummary['stars'];
  let count = 0;
  let sum = 0;
  for (const g of byStars) {
    stars[g.rating as 1 | 2 | 3 | 4 | 5] = g._count._all;
    count += g._count._all;
    sum += g.rating * g._count._all;
  }
  const fits = { RUNS_SMALL: 0, TRUE_TO_SIZE: 0, RUNS_LARGE: 0 } as Record<Fit, number>;
  for (const g of byFit) if (g.fit) fits[g.fit] = g._count._all;
  return { count, average: averageRating(sum, count), stars, fit: fitSummary(fits) };
}

export const REVIEWS_PER_PAGE = 10;

export async function approvedReviews(productId: string, page = 1) {
  return db.review.findMany({
    where: { productId, status: 'APPROVED' },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * REVIEWS_PER_PAGE,
    take: REVIEWS_PER_PAGE,
    // First name only: reviews are public.
    select: { id: true, rating: true, title: true, body: true, fit: true, createdAt: true, user: { select: { name: true } } },
  });
}

// ───────── Moderation (reviews.manage) ─────────

export const moderateSchema = z.strictObject({
  id: z.string().trim().min(1).max(40),
  action: z.enum(['approve', 'hide']),
  reason: z.string().trim().max(300).optional().transform((v) => v || null),
});

export async function moderateReview(actor: Pick<CurrentUser, 'id'>, raw: unknown): Promise<ReviewResult> {
  const p = moderateSchema.safeParse(raw);
  if (!p.success) return { ok: false, status: 400, message: 'Invalid request.' };
  const { id, action, reason } = p.data;
  if (action === 'hide' && !reason) return { ok: false, status: 400, field: 'reason', message: 'Say why it’s hidden (staff only).' };
  const r = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Review" WHERE "id" = ${id} FOR UPDATE`;
    const before = await tx.review.findUnique({ where: { id }, select: { status: true, productId: true, rating: true, product: { select: { slug: true } } } });
    if (!before) return { res: { ok: false, status: 404, message: 'Review not found.' } as ReviewResult, slug: null };
    const status: ReviewStatus = action === 'approve' ? 'APPROVED' : 'HIDDEN';
    if (before.status === status) return { res: { ok: true, message: 'Nothing changed.' } as ReviewResult, slug: null };
    await tx.review.update({ where: { id }, data: { status, hiddenReason: action === 'hide' ? reason : null, moderatedById: actor.id, moderatedAt: new Date() } });
    await refreshRating(tx, before.productId);
    await logAudit({ actor, action: `review.${action}`, entity: 'Review', entityId: id, before: { status: before.status }, after: { status, reason }, tx });
    return { res: { ok: true, message: action === 'approve' ? 'Review approved and shown.' : 'Review hidden.' } as ReviewResult, slug: before.product.slug };
  });
  if (r.slug) revalidateCatalog([r.slug]);
  return r.res;
}

export const REVIEW_STATUSES: ReviewStatus[] = ['PENDING', 'APPROVED', 'HIDDEN'];

export async function listReviewsForModeration(status: ReviewStatus, page: number) {
  const where = { status };
  const [rows, total, counts] = await Promise.all([
    db.review.findMany({
      where,
      orderBy: [{ createdAt: status === 'PENDING' ? 'asc' : 'desc' }, { id: 'asc' }],
      skip: (page - 1) * 25,
      take: 25,
      include: { product: { select: { name: true, slug: true } }, user: { select: { name: true, email: true } }, moderatedBy: { select: { name: true, email: true } } },
    }),
    db.review.count({ where }),
    db.review.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  return { rows, total, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Partial<Record<ReviewStatus, number>> };
}
