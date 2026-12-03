import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/lib/db';
import { cleanup, createUser } from '../auth/helpers';

// Content pages and SEO: the sitemap lists only what shoppers can see, the contact form is
// rate-limited and spam-proofed, newsletter sign-ups keep consent, the inbox and stores are audited.

vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (fn: () => unknown) => fn }));

const { setEmailService } = await import('../../src/server/email');
const { buildSitemap } = await import('../../src/server/seo/sitemap');
const contact = await import('../../src/server/content/contact');
const stores = await import('../../src/server/content/stores');

const RUN = randomUUID().slice(0, 8);
const tag = `cnt-${RUN}`;
const BASE = 'https://shop.example';
let categoryId = '';
let hiddenCategoryId = '';
let colorId = '';
let n = 0;
const ip = () => `cnt-ip-${RUN}-${++n}`;
setEmailService({ send: async () => ({ id: 'x' }) });

async function product(slugPart: string, data: { status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; launchAt?: Date | null; showBeforeLaunch?: boolean; categoryId?: string } = {}) {
  return db.product.create({
    data: {
      name: `Cnt ${slugPart}`,
      slug: `${tag}-${slugPart}`,
      categoryId: data.categoryId ?? categoryId,
      status: data.status ?? 'PUBLISHED',
      sizeGuideNote: 'x',
      hsnCode: '6109',
      launchAt: data.launchAt ?? null,
      showBeforeLaunch: data.showBeforeLaunch ?? false,
      variants: { create: { sku: `${tag}-${slugPart}`.toUpperCase(), size: 'M', colorId, price: 100_000, mrp: 100_000, stock: 3 } },
    },
  });
}

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `Cnt ${RUN}`, slug: `${tag}-cat` } })).id;
  hiddenCategoryId = (await db.category.create({ data: { name: `Cnt hidden ${RUN}`, slug: `${tag}-hidden`, isActive: false } })).id;
  colorId = (await db.color.create({ data: { name: `CntBlack${RUN}`, hex: '#111111' } })).id;
});

afterAll(async () => {
  setEmailService(null);
  const products = await db.product.findMany({ where: { slug: { startsWith: 'cnt-' } }, select: { id: true } });
  await db.productVariant.deleteMany({ where: { productId: { in: products.map((p) => p.id) } } });
  await db.product.deleteMany({ where: { id: { in: products.map((p) => p.id) } } });
  await db.category.deleteMany({ where: { slug: { startsWith: 'cnt-' } } });
  await db.color.deleteMany({ where: { name: { startsWith: 'CntBlack' } } });
  const msgs = await db.contactMessage.findMany({ where: { email: { contains: `cnt-${RUN}` } }, select: { id: true } });
  await db.emailLog.deleteMany({ where: { eventKey: { in: msgs.map((m) => `contact:${m.id}`) } } });
  await db.auditLog.deleteMany({ where: { entityId: { in: msgs.map((m) => m.id) } } });
  await db.contactMessage.deleteMany({ where: { id: { in: msgs.map((m) => m.id) } } });
  await db.newsletterSignup.deleteMany({ where: { email: { contains: `cnt-${RUN}` } } });
  const s = await db.store.findMany({ where: { name: { contains: tag } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entity: 'Store', entityId: { in: s.map((x) => x.id) } } });
  await db.store.deleteMany({ where: { id: { in: s.map((x) => x.id) } } });
  await db.rateLimit.deleteMany({ where: { key: { contains: `cnt-` } } });
  await cleanup();
});

describe('sitemap', () => {
  it('lists published, visible products only, plus categories and the content pages', async () => {
    const day = 86_400_000;
    await product('live');
    await product('draft', { status: 'DRAFT' });
    await product('archived', { status: 'ARCHIVED' });
    await product('unlaunched', { launchAt: new Date(Date.now() + day) });
    await product('soon', { launchAt: new Date(Date.now() + day), showBeforeLaunch: true });
    await product('launched', { launchAt: new Date(Date.now() - day) });
    await product('in-hidden-category', { categoryId: hiddenCategoryId });

    const urls = (await buildSitemap(BASE)).map((e) => e.url);
    const ours = urls.filter((u) => u.includes(`/product/${tag}-`)).map((u) => u.replace(`${BASE}/product/${tag}-`, '')).sort();
    expect(ours).toEqual(['launched', 'live', 'soon']);
    expect(urls).toContain(`${BASE}/shop/${tag}-cat`);
    expect(urls).not.toContain(`${BASE}/shop/${tag}-hidden`);
    for (const p of ['/', '/shop', '/about', '/contact', '/faq', '/stores', '/privacy', '/terms', '/shipping-policy', '/returns-policy', '/cancellation-policy']) expect(urls).toContain(`${BASE}${p}`);
    // Never private pages.
    expect(urls.some((u) => /\/(account|cart|checkout|admin|order|api|login|search)/.test(u))).toBe(false);
  });
});

describe('contact form', () => {
  const valid = (email: string) => ({ name: 'Arjun', email, topic: 'order', orderNumber: 'web-2026-000123', message: 'Where is my parcel, please?' });

  it('saves the message and alerts the admins; never auto-replies to the sender', async () => {
    const email = `cnt-${RUN}-a@example.com`;
    const r = await contact.submitContact(valid(email), { ip: ip() });
    expect(r).toMatchObject({ ok: true });
    const m = await db.contactMessage.findFirstOrThrow({ where: { email } });
    expect(m).toMatchObject({ status: 'NEW', orderNumber: 'WEB-2026-000123', topic: 'order' });
    expect(m.ipHash).toMatch(/^[0-9a-f]{32}$/); // never the raw IP
    const mails = await db.emailLog.findMany({ where: { eventKey: `contact:${m.id}` } });
    expect(mails.every((x) => x.template === 'adminContactMessage' && x.recipient !== email)).toBe(true);
  });

  it('is rate-limited per email (3 an hour) and per IP (5 an hour)', async () => {
    const email = `cnt-${RUN}-b@example.com`;
    for (let i = 0; i < 3; i++) expect(await contact.submitContact(valid(email), { ip: ip() })).toMatchObject({ ok: true });
    expect(await contact.submitContact(valid(email), { ip: ip() })).toMatchObject({ ok: false });
    expect(await db.contactMessage.count({ where: { email } })).toBe(3);

    const sameIp = ip();
    const results = [];
    for (let i = 0; i < 6; i++) results.push((await contact.submitContact(valid(`cnt-${RUN}-ip${i}@example.com`), { ip: sameIp })).ok);
    expect(results).toEqual([true, true, true, true, true, false]);
  });

  it('a filled honeypot looks successful but stores nothing; unknown fields are refused', async () => {
    const email = `cnt-${RUN}-bot@example.com`;
    expect(await contact.submitContact({ ...valid(email), website: 'http://spam.example' }, { ip: ip() })).toMatchObject({ ok: true });
    expect(await db.contactMessage.count({ where: { email } })).toBe(0);
    expect(await contact.submitContact({ ...valid(email), status: 'HANDLED' }, { ip: ip() })).toMatchObject({ ok: false });
  });

  it('marking handled is audited; housekeeping deletes handled messages after 180 days only', async () => {
    const staff = await createUser({ role: 'STAFF' });
    const email = `cnt-${RUN}-h@example.com`;
    await contact.submitContact(valid(email), { ip: ip() });
    const m = await db.contactMessage.findFirstOrThrow({ where: { email } });
    expect(await contact.setMessageHandled(staff, { id: m.id, handled: true })).toMatchObject({ ok: true });
    expect(await db.contactMessage.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ status: 'HANDLED', handledById: staff.id });
    expect(await db.auditLog.count({ where: { entity: 'ContactMessage', entityId: m.id, action: 'contact.handle' } })).toBe(1);

    const later = new Date(Date.now() + 179 * 86_400_000);
    await contact.deleteOldMessages(later);
    expect(await db.contactMessage.count({ where: { id: m.id } })).toBe(1);
    await contact.deleteOldMessages(new Date(Date.now() + 181 * 86_400_000));
    expect(await db.contactMessage.count({ where: { id: m.id } })).toBe(0);
  });
});

describe('newsletter', () => {
  it('stores the address lower-case with the consent wording; signing up twice gives the same reply', async () => {
    const email = `CNT-${RUN}-News@Example.com`;
    const a = await contact.subscribeNewsletter({ email, source: 'home' }, { ip: ip() });
    const b = await contact.subscribeNewsletter({ email: email.toLowerCase(), source: 'home' }, { ip: ip() });
    expect(a).toEqual(b);
    const rows = await db.newsletterSignup.findMany({ where: { email: email.toLowerCase() } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.consentText).toBe((await import('../../src/lib/contact/rules')).NEWSLETTER_CONSENT);
  });

  it('removal deletes the row and audits without the address', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const email = `cnt-${RUN}-rm@example.com`;
    await contact.subscribeNewsletter({ email }, { ip: ip() });
    const row = await db.newsletterSignup.findUniqueOrThrow({ where: { email } });
    expect(await contact.removeSignup(admin, { id: row.id })).toMatchObject({ ok: true });
    expect(await db.newsletterSignup.count({ where: { email } })).toBe(0);
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: row.id, action: 'newsletter.remove' } });
    expect(JSON.stringify(audit)).not.toContain(email);
    await db.auditLog.delete({ where: { id: audit.id } });
  });
});

describe('stores', () => {
  const base = { name: `${tag} Indiranagar`, line1: '100 Feet Road', line2: '', city: 'Bengaluru', state: 'karnataka', pincode: '560038', phone: '', hours: 'Mon–Sun 11 am – 9 pm', mapUrl: '', isActive: true, sortOrder: '' };

  it('saves with a normalised state, audits, and lists only active stores publicly', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const r = await stores.saveStore(admin, null, base);
    expect(r).toMatchObject({ ok: true });
    const s = await db.store.findFirstOrThrow({ where: { name: base.name } });
    expect(s.state).toBe('Karnataka');
    expect(await db.auditLog.count({ where: { entity: 'Store', entityId: s.id, action: 'store.create' } })).toBe(1);
    expect((await stores.loadActiveStores()).some((x) => x.id === s.id)).toBe(true);
    await stores.saveStore(admin, s.id, { ...base, isActive: false });
    expect((await stores.loadActiveStores()).some((x) => x.id === s.id)).toBe(false);
  });

  it('refuses unsafe map links and bad pincodes (in the form and in the database)', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    expect(await stores.saveStore(admin, null, { ...base, mapUrl: 'javascript:alert(1)' })).toMatchObject({ ok: false, errors: { mapUrl: expect.any(String) } });
    expect(await stores.saveStore(admin, null, { ...base, pincode: '012345' })).toMatchObject({ ok: false, errors: { pincode: expect.any(String) } });
    await expect(db.store.create({ data: { name: `${tag} bad`, line1: 'x', city: 'x', state: 'Goa', pincode: '403001', mapUrl: 'http://maps.example' } })).rejects.toThrow();
  });
});
