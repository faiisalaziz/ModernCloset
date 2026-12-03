import { describe, expect, it } from 'vitest';
import { fillAnnouncement, isLive, isSafeLink, liveItems } from '../../src/lib/content/schedule';
import { productInputSchema } from '../../src/lib/catalog/validation';
import { averageRating, fitSummary, reviewSchema } from '../../src/lib/reviews/rules';
import { timeLeft } from '../../src/components/product/Countdown';

const ist = (s: string) => new Date(`${s}+05:30`);

describe('scheduled homepage content', () => {
  const item = (over: Partial<Parameters<typeof isLive>[0]> = {}) => ({ isActive: true, sortOrder: 0, startsAt: null, endsAt: null, ...over });
  it('shows only inside its dates (start included, end excluded) and when switched on', () => {
    const banner = item({ startsAt: ist('2026-12-20T00:00:00'), endsAt: ist('2026-12-25T00:00:00') });
    expect(isLive(banner, ist('2026-12-19T23:59:59'))).toBe(false);
    expect(isLive(banner, ist('2026-12-20T00:00:00'))).toBe(true);
    expect(isLive(banner, ist('2026-12-24T23:59:59'))).toBe(true);
    expect(isLive(banner, ist('2026-12-25T00:00:00'))).toBe(false);
    expect(isLive({ ...banner, isActive: false }, ist('2026-12-21T12:00:00'))).toBe(false);
    expect(isLive(item(), new Date())).toBe(true); // no dates = always
  });
  it('orders live items by sortOrder, then oldest first', () => {
    const a = { ...item({ sortOrder: 2 }), id: 'a', createdAt: new Date(1) };
    const b = { ...item({ sortOrder: 1 }), id: 'b', createdAt: new Date(3) };
    const c = { ...item({ sortOrder: 1 }), id: 'c', createdAt: new Date(2) };
    const off = { ...item({ isActive: false }), id: 'off', createdAt: new Date(0) };
    expect(liveItems([a, b, c, off], new Date()).map((x) => x.id)).toEqual(['c', 'b', 'a']);
  });
  it('allows only site paths and https links', () => {
    for (const ok of ['/', '/shop', '/shop/jackets?sort=new', 'https://instagram.com/modern.closet']) expect(isSafeLink(ok)).toBe(true);
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'http://example.com', '//evil.example', '/\\evil.example', 'shop', '', '/a b', '/"><script>']) expect(isSafeLink(bad)).toBe(false);
  });
  it('fills the free-shipping amount', () => {
    expect(fillAnnouncement('Free shipping above {freeShippingFrom}', '₹1,499')).toBe('Free shipping above ₹1,499');
    expect(fillAnnouncement('New drop {freeShippingFrom} today', null)).toBe('New drop today');
  });
});

describe('reviews', () => {
  it('average to one decimal; none without reviews', () => {
    expect(averageRating(13, 3)).toBe(4.3);
    expect(averageRating(0, 0)).toBeNull();
  });
  it('fit summary needs at least 3 answers and names the most common', () => {
    expect(fitSummary({ RUNS_SMALL: 1, TRUE_TO_SIZE: 1, RUNS_LARGE: 0 })).toBeNull();
    expect(fitSummary({ RUNS_SMALL: 1, TRUE_TO_SIZE: 5, RUNS_LARGE: 1 })).toMatchObject({ label: 'True to size', percent: 71 });
    expect(fitSummary({ RUNS_SMALL: 4, TRUE_TO_SIZE: 1, RUNS_LARGE: 0 })).toMatchObject({ label: 'Runs small', percent: 80 });
  });
  it('rating must be 1 to 5; extra fields are refused', () => {
    expect(reviewSchema.safeParse({ productSlug: 'x', rating: 0 }).success).toBe(false);
    expect(reviewSchema.safeParse({ productSlug: 'x', rating: 6 }).success).toBe(false);
    expect(reviewSchema.safeParse({ productSlug: 'x', rating: 5, status: 'APPROVED' }).success).toBe(false);
    expect(reviewSchema.parse({ productSlug: 'x', rating: '4', title: '  ', fit: 'RUNS_LARGE' })).toMatchObject({ rating: 4, title: null, fit: 'RUNS_LARGE' });
  });
});

describe('launch time (Coming soon)', () => {
  it('the form’s India time becomes the right instant; a plain date is midnight IST', () => {
    const base = { name: 'X', slug: 'x', categoryId: 'c', status: 'DRAFT' };
    expect(productInputSchema.parse({ ...base, launchAt: '2026-12-20T18:00' }).launchAt?.toISOString()).toBe('2026-12-20T12:30:00.000Z');
    expect(productInputSchema.parse({ ...base, launchAt: '2026-12-20' }).launchAt?.toISOString()).toBe('2026-12-19T18:30:00.000Z');
  });
  it('countdown parts, and nothing once it has passed', () => {
    const now = ist('2026-12-18T10:00:00');
    expect(timeLeft(ist('2026-12-20T14:30:15'), now)).toEqual({ d: 2, h: 4, m: 30, s: 15 });
    expect(timeLeft(now, now)).toBeNull();
  });
});
