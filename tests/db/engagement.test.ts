import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/lib/db';
import type { EmailMessage } from '../../src/server/email';
import { cleanup, createUser } from '../auth/helpers';

// Reviews (verified buyers only, moderation, rating totals), back-in-stock (once, not before launch),
// Coming-soon products (visible but not purchasable), scheduled homepage content, and wishlists.

vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (fn: () => unknown) => fn }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': `eng-test-${Math.random()}` }) }));

const { setEmailService } = await import('../../src/server/email');
const reviews = await import('../../src/server/reviews/reviews');
const { queueBackInStock } = await import('../../src/server/payments/emails');
const { sendDueEmails } = await import('../../src/server/email/outbox');
const { requestBackInStock } = await import('../../src/server/shop/back-in-stock');
const { addItem } = await import('../../src/server/cart/cart');
const { loadHomeContent, saveContent } = await import('../../src/server/content/content');
const wishlist = await import('../../src/server/wishlist/wishlist');

const RUN = randomUUID().slice(0, 8);
const tag = `eng-${RUN}`;
let categoryId = '';
let colorId = '';
let n = 0;
let sent: EmailMessage[] = [];
setEmailService({
  async send(m) {
    sent.push(m);
    return { id: 'x' };
  },
});

async function product(opts: { stock?: number; launchAt?: Date | null; showBeforeLaunch?: boolean } = {}) {
  const p = await db.product.create({
    data: {
      name: `Eng Tee ${++n}`,
      slug: `${tag}-${n}`,
      categoryId,
      status: 'PUBLISHED',
      sizeGuideNote: 'x',
      hsnCode: '6109',
      launchAt: opts.launchAt ?? null,
      showBeforeLaunch: opts.showBeforeLaunch ?? false,
      variants: { create: { sku: `${tag}-${n}`.toUpperCase(), size: 'M', colorId, price: 100_000, mrp: 100_000, stock: opts.stock ?? 5 } },
    },
    include: { variants: true },
  });
  return { product: p, variant: p.variants[0]! };
}

/** An order for this customer; delivered or not. */
async function bought(userId: string, variantId: string, sku: string, delivered: boolean) {
  const address = { fullName: 'A', phone: '9876543210', line1: '1', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
  return db.order.create({
    data: {
      orderNumber: `WEB-2026-${String(400000 + ++n + Math.floor(Math.random() * 90000)).padStart(6, '0')}`,
      userId,
      email: `${tag}-${n}@example.com`,
      phone: '9876543210',
      status: delivered ? 'DELIVERED' : 'PAID',
      subtotal: 100_000,
      grandTotal: 100_000,
      paidAt: new Date(),
      deliveredAt: delivered ? new Date() : null,
      shippingAddress: address,
      billingAddress: address,
      items: { create: { variantId, productName: 'Eng Tee', sku, size: 'M', colorName: 'Black', unitPrice: 100_000, quantity: 1, lineTotal: 100_000, gstRate: 0, gstAmount: 0 } },
    },
  });
}

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `Eng ${RUN}`, slug: `${tag}-cat` } })).id;
  colorId = (await db.color.create({ data: { name: `EngBlack${RUN}`, hex: '#111111' } })).id;
});
beforeEach(() => {
  sent = [];
});

afterAll(async () => {
  setEmailService(null);
  const products = await db.product.findMany({ where: { slug: { startsWith: 'eng-' } }, select: { id: true, variants: { select: { id: true } } } });
  const pids = products.map((p) => p.id);
  const vids = products.flatMap((p) => p.variants.map((v) => v.id));
  const orders = await db.order.findMany({ where: { items: { some: { variantId: { in: vids } } } }, select: { id: true } });
  await db.review.deleteMany({ where: { productId: { in: pids } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } });
  await db.order.deleteMany({ where: { id: { in: orders.map((o) => o.id) } } });
  await db.backInStockRequest.deleteMany({ where: { variantId: { in: vids } } });
  await db.emailLog.deleteMany({ where: { recipient: { startsWith: 'eng-' } } });
  await db.cartItem.deleteMany({ where: { variantId: { in: vids } } });
  await db.wishlistItem.deleteMany({ where: { productId: { in: pids } } });
  await db.auditLog.deleteMany({ where: { entity: { in: ['Review', 'Announcement', 'HeroBanner', 'FeaturedCollection'] }, action: { startsWith: 'content.' }, after: { path: ['text'], string_contains: tag } } });
  await db.announcement.deleteMany({ where: { text: { contains: tag } } });
  await db.stockMovement.deleteMany({ where: { variantId: { in: vids } } });
  await db.product.deleteMany({ where: { id: { in: pids } } });
  await db.category.deleteMany({ where: { slug: { startsWith: 'eng-' } } });
  await db.color.deleteMany({ where: { name: { startsWith: 'EngBlack' } } });
  await cleanup();
});

describe('reviews', () => {
  it('only customers who received the product can review it', async () => {
    const { product: p, variant: v } = await product();
    const receiver = await createUser({ verified: true });
    const paidOnly = await createUser({ verified: true });
    const stranger = await createUser({ verified: true });
    await bought(receiver.id, v.id, v.sku, true);
    await bought(paidOnly.id, v.id, v.sku, false);
    const body = { productSlug: p.slug, rating: 5, title: 'Great', body: 'Fits well', fit: 'TRUE_TO_SIZE' };
    expect(await reviews.submitReview(paidOnly, body)).toMatchObject({ ok: false, status: 403 });
    expect(await reviews.submitReview(stranger, body)).toMatchObject({ ok: false, status: 403 });
    expect(await reviews.submitReview(receiver, body)).toMatchObject({ ok: true });
    expect(await db.review.count({ where: { productId: p.id } })).toBe(1);
    expect((await reviews.myReviewState(paidOnly.id, p.id)).canReview).toBe(false);
    expect((await reviews.myReviewState(receiver.id, p.id)).canReview).toBe(true);
  });

  it('nothing shows until approved; totals follow approve, hide and edits; one review per customer', async () => {
    const { product: p, variant: v } = await product();
    const [a, b] = [await createUser({ verified: true }), await createUser({ verified: true })];
    const staff = await createUser({ role: 'STAFF' });
    for (const u of [a, b]) await bought(u.id, v.id, v.sku, true);
    await reviews.submitReview(a, { productSlug: p.slug, rating: 5, fit: 'RUNS_SMALL' });
    await reviews.submitReview(b, { productSlug: p.slug, rating: 2 });
    expect(await reviews.approvedReviews(p.id)).toEqual([]);
    expect((await reviews.reviewSummary(p.id)).count).toBe(0);

    const [ra, rb] = await Promise.all([db.review.findFirstOrThrow({ where: { userId: a.id } }), db.review.findFirstOrThrow({ where: { userId: b.id } })]);
    await reviews.moderateReview(staff, { id: ra.id, action: 'approve' });
    await reviews.moderateReview(staff, { id: rb.id, action: 'approve' });
    expect(await db.product.findUniqueOrThrow({ where: { id: p.id }, select: { ratingCount: true, ratingSum: true } })).toEqual({ ratingCount: 2, ratingSum: 7 });
    expect(await reviews.reviewSummary(p.id)).toMatchObject({ count: 2, average: 3.5, stars: { 5: 1, 2: 1 } });

    expect(await reviews.moderateReview(staff, { id: rb.id, action: 'hide' })).toMatchObject({ ok: false, status: 400 }); // needs a reason
    await reviews.moderateReview(staff, { id: rb.id, action: 'hide', reason: 'Off-topic' });
    expect(await db.product.findUniqueOrThrow({ where: { id: p.id }, select: { ratingCount: true, ratingSum: true } })).toEqual({ ratingCount: 1, ratingSum: 5 });

    // Editing an approved review sends it back to moderation and out of the totals; still one review.
    await reviews.submitReview(a, { productSlug: p.slug, rating: 4 });
    expect(await db.review.count({ where: { userId: a.id, productId: p.id } })).toBe(1);
    expect(await db.review.findUniqueOrThrow({ where: { id: ra.id } })).toMatchObject({ status: 'PENDING', rating: 4 });
    expect(await db.product.findUniqueOrThrow({ where: { id: p.id }, select: { ratingCount: true } })).toEqual({ ratingCount: 0 });
    expect(await db.auditLog.count({ where: { entityId: { in: [ra.id, rb.id] } } })).toBe(3);
  });
});

describe('back in stock and Coming soon', () => {
  it('sold-out variant: emailed once when it comes back', async () => {
    const { variant: v } = await product({ stock: 0 });
    const email = `${tag}-bis@example.com`;
    expect(await requestBackInStock({ variantId: v.id, email }, { ip: `${tag}-ip-1` })).toMatchObject({ ok: true });
    await queueBackInStock();
    expect(await db.emailLog.count({ where: { recipient: email } })).toBe(0);
    await db.productVariant.update({ where: { id: v.id }, data: { stock: 3 } });
    await queueBackInStock();
    await queueBackInStock();
    await sendDueEmails({ limit: 50 });
    expect(sent.filter((m) => m.to === email)).toHaveLength(1);
  });

  it('a Coming-soon product is visible, can’t be bought, and only emails after launch', async () => {
    const { product: p, variant: v } = await product({ stock: 5, launchAt: new Date(Date.now() + 86_400_000), showBeforeLaunch: true });
    const hidden = await product({ stock: 5, launchAt: new Date(Date.now() + 86_400_000), showBeforeLaunch: false });
    const visible = await db.product.findMany({ where: { id: { in: [p.id, hidden.product.id] }, OR: [{ launchAt: null }, { launchAt: { lte: new Date() } }, { showBeforeLaunch: true }] }, select: { id: true } });
    expect(visible.map((x) => x.id)).toEqual([p.id]);

    const user = await createUser({ verified: true });
    expect(await addItem({ userId: user.id, token: null }, { variantId: v.id, quantity: 1 })).toMatchObject({ ok: false, status: 404 });

    const email = `${tag}-drop@example.com`;
    expect(await requestBackInStock({ variantId: v.id, email }, { ip: `${tag}-ip-2` })).toMatchObject({ ok: true }); // in stock, but not launched yet
    await queueBackInStock();
    expect(await db.emailLog.count({ where: { recipient: email } })).toBe(0);
    await db.product.update({ where: { id: p.id }, data: { launchAt: new Date(Date.now() - 1000) } });
    await queueBackInStock();
    expect(await db.emailLog.count({ where: { recipient: email } })).toBe(1);
    expect(await addItem({ userId: user.id, token: null }, { variantId: v.id, quantity: 1 })).toMatchObject({ ok: true });
  });
});

describe('homepage content', () => {
  it('scheduled announcements show only within their dates; links must be safe', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const ist = (s: string) => `${s}`;
    expect(await saveContent(admin, 'announcement', null, { text: `${tag} bad`, linkUrl: 'javascript:alert(1)', isActive: true, sortOrder: '0', startsAt: '', endsAt: '' })).toMatchObject({ ok: false, errors: { linkUrl: expect.any(String) } });
    const r = await saveContent(admin, 'announcement', null, { text: `${tag} Free shipping above {freeShippingFrom}`, linkUrl: '/shop', isActive: true, sortOrder: '-5', startsAt: ist('2030-01-10T10:00'), endsAt: ist('2030-01-12T00:00') });
    expect(r.ok).toBe(true);
    const at = (s: string) => loadHomeContent(new Date(`${s}+05:30`));
    expect((await at('2030-01-10T09:59:59')).announcement?.text ?? '').not.toContain(tag);
    expect((await at('2030-01-10T10:00:00')).announcement?.text).toMatch(new RegExp(`${tag} Free shipping above ₹`));
    expect((await at('2030-01-12T00:00:00')).announcement?.text ?? '').not.toContain(tag);
  });
});

describe('wishlist', () => {
  it('own list only; guest list merges without duplicates; hidden products drop out', async () => {
    const [a, b] = [await createUser({ verified: true }), await createUser({ verified: true })];
    const { product: p1 } = await product();
    const { product: p2 } = await product();
    const { product: draft } = await product();
    await db.product.update({ where: { id: draft.id }, data: { status: 'DRAFT' } });

    expect(await wishlist.addToWishlist(a.id, { productId: p1.id })).toMatchObject({ ok: true, ids: [p1.id] });
    expect(await wishlist.addToWishlist(a.id, { productId: draft.id })).toMatchObject({ ok: false, status: 404 });
    expect(await wishlist.addToWishlist(a.id, { productId: p1.id, userId: b.id })).toMatchObject({ ok: false, status: 400 });
    // B removing A's product only touches B's own list.
    await wishlist.removeFromWishlist(b.id, p1.id);
    expect(await wishlist.wishlistIds(a.id)).toEqual([p1.id]);

    expect(await wishlist.mergeWishlist(a.id, { productIds: [p1.id, p2.id, p2.id, draft.id] })).toMatchObject({ ok: true });
    expect((await wishlist.wishlistIds(a.id)).sort()).toEqual([p1.id, p2.id].sort());

    await db.product.update({ where: { id: p2.id }, data: { status: 'ARCHIVED' } });
    expect(await wishlist.wishlistIds(a.id)).toEqual([p1.id]);
  });
});
