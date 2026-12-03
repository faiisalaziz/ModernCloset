import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import { db } from '../../src/lib/db';
import { RUN, cleanup, createUser } from './helpers';

let session: Session | null = null;
vi.mock('@/auth', () => ({ auth: async () => session }));
class Redirect extends Error {
  constructor(public url: string) {
    super(`redirect:${url}`);
  }
}
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));

const categories = await import('../../src/server/catalog/categories');
const colors = await import('../../src/server/catalog/colors');
const guides = await import('../../src/server/catalog/size-guides');
const settingsForm = await import('../../src/server/settings-form');
const pincodes = await import('../../src/server/shipping/pincodes');
const categoryActions = await import('../../src/app/admin/categories/actions');
const settingsActions = await import('../../src/app/admin/settings/actions');
const pincodeActions = await import('../../src/app/admin/pincodes/actions');

const tag = RUN.toLowerCase();
let admin: Awaited<ReturnType<typeof createUser>>;
const createdCategoryIds: string[] = [];
const pins = (n: number) => String(900000 + Number.parseInt(RUN.slice(0, 4), 16) % 9000 * 10 + n).slice(0, 6); // unique 6-digit pincodes for this run

beforeAll(async () => {
  admin = await createUser({ role: 'ADMIN' });
});
beforeEach(() => {
  session = null;
});
afterAll(async () => {
  await db.product.deleteMany({ where: { slug: { startsWith: `t-${tag}` } } });
  await db.sizeGuide.deleteMany({ where: { name: { contains: RUN } } });
  // Delete deepest categories first.
  for (let i = 0; i < 4; i++) await db.category.deleteMany({ where: { id: { in: createdCategoryIds }, children: { none: {} } } });
  await db.color.deleteMany({ where: { name: { contains: RUN, mode: 'insensitive' } } });
  await db.serviceablePincode.deleteMany({ where: { city: { startsWith: `T${RUN}` } } });
  await db.setting.deleteMany({}); // test database: back to defaults
  await db.auditLog.deleteMany({ where: { actorId: admin.id } });
  await cleanup();
});

const signInAs = (u: { id: string; role: Session['user']['role']; sessionVersion: number }) => {
  session = { user: { id: u.id, role: u.role, email: 'x@example.com' }, sessionVersion: u.sessionVersion, expires: new Date(Date.now() + 60_000).toISOString() };
};

async function cat(name: string, parentId?: string, slug?: string) {
  const r = await categories.createCategory({ name, parentId, slug }, admin);
  if (!r.ok) throw new Error(JSON.stringify(r));
  createdCategoryIds.push(r.id);
  return db.category.findUniqueOrThrow({ where: { id: r.id } });
}

describe('categories', () => {
  it('auto-generates unique slugs for duplicate names', async () => {
    const a = await cat(`Jeans ${RUN}`);
    const b = await cat(`Jeans ${RUN}`);
    expect(a.slug).toBe(`jeans-${tag}`);
    expect(b.slug).toBe(`jeans-${tag}-2`);
  });

  it('rejects a slug that is already taken, and handles extremely long names', async () => {
    const a = await cat(`Shorts ${RUN}`);
    expect(await categories.createCategory({ name: 'Other', slug: a.slug }, admin)).toMatchObject({ ok: false, errors: { slug: expect.stringMatching(/already uses/) } });
    expect(await categories.createCategory({ name: 'x'.repeat(81) }, admin)).toMatchObject({ ok: false, errors: { name: expect.stringMatching(/80 characters/) } });
    const long = await cat(`${RUN} ${'Very long name '.repeat(5)}`.slice(0, 80));
    expect(long.slug.length).toBeLessThanOrEqual(80);
  });

  it('enforces the tree rules on create and update', async () => {
    const top = await cat(`Bottoms ${RUN}`);
    const mid = await cat(`Denim ${RUN}`, top.id);
    const leaf = await cat(`Slim ${RUN}`, mid.id);
    expect(await categories.createCategory({ name: `Deeper ${RUN}`, parentId: leaf.id }, admin)).toMatchObject({ ok: false, errors: { parentId: expect.stringMatching(/3 levels/) } });
    expect(await categories.updateCategory(top.id, { name: top.name, slug: top.slug, parentId: leaf.id, isActive: true }, admin)).toMatchObject({ ok: false, errors: { parentId: expect.stringMatching(/own subcategories/) } });
    expect(await categories.updateCategory(mid.id, { name: mid.name, slug: mid.slug, parentId: mid.id, isActive: true }, admin)).toMatchObject({ ok: false, errors: { parentId: expect.stringMatching(/own parent/) } });
  });

  it('blocks deleting a category that has subcategories or products', async () => {
    const parent = await cat(`Outer ${RUN}`);
    const child = await cat(`Parkas ${RUN}`, parent.id);
    expect(await categories.deleteCategory(parent.id, admin)).toMatchObject({ ok: false, message: expect.stringMatching(/1 subcategory/) });
    await db.product.create({ data: { name: 'P', slug: `t-${tag}-p1`, categoryId: child.id } });
    expect(await categories.deleteCategory(child.id, admin)).toMatchObject({ ok: false, message: expect.stringMatching(/1 product/) });
    await db.product.deleteMany({ where: { slug: `t-${tag}-p1` } });
    expect(await categories.deleteCategory(child.id, admin)).toEqual({ ok: true });
    expect(await db.auditLog.count({ where: { entityId: child.id, action: 'category.delete' } })).toBe(1);
  });

  it('reorders siblings and refuses a stale list', async () => {
    const parent = await cat(`Tops ${RUN}`);
    const a = await cat(`A ${RUN}`, parent.id);
    const b = await cat(`B ${RUN}`, parent.id);
    expect(await categories.reorderCategories(parent.id, [b.id, a.id], admin)).toEqual({ ok: true });
    const order = await db.category.findMany({ where: { parentId: parent.id }, orderBy: { sortOrder: 'asc' }, select: { id: true } });
    expect(order.map((o) => o.id)).toEqual([b.id, a.id]);
    expect(await categories.reorderCategories(parent.id, [a.id], admin)).toMatchObject({ ok: false });
  });

  it('customers can’t use category actions; staff can', async () => {
    signInAs(await createUser({ role: 'CUSTOMER' }));
    expect(await categoryActions.setCategoryActiveAction(createdCategoryIds[0]!, false)).toMatchObject({ ok: false });
    signInAs(await createUser({ role: 'STAFF' }));
    expect(await categoryActions.setCategoryActiveAction(createdCategoryIds[0]!, false)).toEqual({ ok: true });
  });
});

describe('colours', () => {
  it('treats names case-insensitively and normalises hex', async () => {
    const r = await colors.createColor({ name: `teal  ${RUN}`, hex: '1A9E9E' }, admin);
    expect(r).toMatchObject({ ok: true, color: { hex: '#1a9e9e' } });
    if (r.ok) expect(r.color.name).toMatch(/^Teal \w+$/); // title case, extra spaces collapsed
    expect(await colors.createColor({ name: `TEAL ${RUN}`, hex: '#000000' }, admin)).toMatchObject({ ok: false, errors: { name: expect.stringMatching(/already exists/) } });
    expect(await colors.createColor({ name: 'x'.repeat(41), hex: '#000000' }, admin)).toMatchObject({ ok: false });
    expect(await colors.createColor({ name: `Bad ${RUN}`, hex: 'zzz' }, admin)).toMatchObject({ ok: false, errors: { hex: expect.any(String) } });
  });

  it('blocks deleting a colour a variant uses', async () => {
    const c = await colors.createColor({ name: `Rust ${RUN}`, hex: '#b7410e' }, admin);
    if (!c.ok) throw new Error('setup');
    const category = await cat(`Colour test ${RUN}`);
    await db.product.create({ data: { name: 'P', slug: `t-${tag}-p2`, categoryId: category.id, variants: { create: { sku: `T-${RUN}-RUST`.toUpperCase(), size: 'M', colorId: c.color.id, mrp: 1000, price: 1000 } } } });
    expect(await colors.deleteColor(c.color.id, admin)).toMatchObject({ ok: false, message: expect.stringMatching(/used by 1 variant/) });
    await db.product.deleteMany({ where: { slug: `t-${tag}-p2` } });
    expect(await colors.deleteColor(c.color.id, admin)).toEqual({ ok: true });
  });
});

describe('size guides', () => {
  const table = { columns: ['Size', 'Chest'], rows: [['M', '96-100'], ['L', '101-105']] };

  it('saves a valid table and rejects bad cells', async () => {
    expect(await guides.saveSizeGuide(null, { name: `Jackets ${RUN}`, categoryId: '', table }, admin)).toMatchObject({ ok: true });
    const bad = await guides.saveSizeGuide(null, { name: `Bad ${RUN}`, categoryId: '', table: { columns: ['Size', 'Chest'], rows: [['M', 'big']] } }, admin);
    expect(bad).toMatchObject({ ok: false, errors: { 'table.rows.0.1': expect.stringMatching(/measurement/) } });
  });

  it('blocks deleting a guide that products use', async () => {
    const g = await guides.saveSizeGuide(null, { name: `Used ${RUN}`, categoryId: '', table }, admin);
    if (!g.ok) throw new Error('setup');
    const category = await cat(`Guide test ${RUN}`);
    await db.product.create({ data: { name: 'P', slug: `t-${tag}-p3`, categoryId: category.id, sizeGuideId: g.id } });
    expect(await guides.deleteSizeGuide(g.id, admin)).toMatchObject({ ok: false, message: expect.stringMatching(/1 product uses/) });
    await db.product.deleteMany({ where: { slug: `t-${tag}-p3` } });
    expect(await guides.deleteSizeGuide(g.id, admin)).toEqual({ ok: true });
  });
});

describe('settings', () => {
  const form = {
    businessName: 'Modern Closet',
    gstin: '27AAPFU0939F1ZV',
    address: 'Mumbai',
    state: 'Maharashtra',
    defaultGstPercent: '5',
    pricesIncludeGst: true,
    shippingTaxable: false,
    slabThreshold: '2500',
    slabLowPercent: '5',
    slabHighPercent: '18',
    flatFee: '79',
    freeAbove: '',
    expiryMinutes: '45',
    lowStockThreshold: '5',
    alertEmails: '',
    returnWindowDays: '7',
    returnReasons: 'Wrong size\nDefective or damaged\nNot as shown\nChanged my mind',
    refundShipping: false,
    invoicePrefix: 'MCX',
  };

  it('saves only changed keys and audits each with before and after', async () => {
    await db.setting.deleteMany({});
    const r = await settingsForm.saveSettings(form, admin);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.changed.sort()).toEqual(['business.address', 'business.gstin', 'business.state', 'invoice.prefix', 'orders.expiryMinutes', 'shipping.flatFeePaise', 'shipping.freeAbovePaise'].sort());
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: 'settings.update', entityId: 'shipping.flatFeePaise', actorId: admin.id } });
    expect(audit.before).toEqual({ value: 9_900 });
    expect(audit.after).toEqual({ value: 7_900 });

    const again = await settingsForm.saveSettings(form, admin);
    expect(again).toEqual({ ok: true, changed: [] });
  });

  it('rejects invalid settings without saving anything', async () => {
    const before = await db.setting.count();
    expect(await settingsForm.saveSettings({ ...form, gstin: '27AAPFU0939F1ZW', expiryMinutes: '2' }, admin)).toMatchObject({ ok: false, errors: { gstin: expect.any(String), expiryMinutes: expect.any(String) } });
    expect(await db.setting.count()).toBe(before);
  });

  it('only admins can save settings', async () => {
    signInAs(await createUser({ role: 'STAFF' }));
    expect(await settingsActions.saveSettingsAction({}, new FormData())).toMatchObject({ ok: false, message: expect.stringMatching(/access/) });
  });
});

describe('pincodes', () => {
  it('adds one, refuses duplicates and bad input', async () => {
    expect(await pincodes.createPincode({ pincode: pins(1), city: `T${RUN} City`, state: 'Delhi', shippingCharge: '' }, admin)).toEqual({ ok: true });
    expect(await pincodes.createPincode({ pincode: pins(1), city: `T${RUN} City`, state: 'Delhi' }, admin)).toMatchObject({ ok: false, errors: { pincode: expect.stringMatching(/already/) } });
    expect(await pincodes.createPincode({ pincode: '012345', city: '', state: 'Nowhere' }, admin)).toMatchObject({ ok: false, errors: { pincode: expect.any(String), city: expect.any(String), state: expect.any(String) } });
  });

  it('previews then imports a CSV: creates, updates, skips bad rows, audits', async () => {
    const csv = ['pincode,city,state,shipping_charge,active', `${pins(1)},T${RUN} Updated,Delhi,59,yes`, `${pins(2)},T${RUN} New,Karnataka,,no`, 'abc,Bad,Delhi,,'].join('\n');
    const preview = await pincodes.previewPincodeImport(csv);
    expect(preview).toMatchObject({ creates: 1, updates: 1 });
    expect(preview.errors).toHaveLength(1);
    expect(await db.serviceablePincode.count({ where: { pincode: pins(2) } })).toBe(0); // preview saved nothing

    expect(await pincodes.importPincodes(csv, admin)).toEqual({ ok: true, created: 1, updated: 1, skipped: 1 });
    expect(await db.serviceablePincode.findUniqueOrThrow({ where: { pincode: pins(1) } })).toMatchObject({ city: `T${RUN} Updated`, shippingCharge: 5900 });
    expect(await db.serviceablePincode.findUniqueOrThrow({ where: { pincode: pins(2) } })).toMatchObject({ state: 'Karnataka', isActive: false, shippingCharge: null });
    expect(await db.auditLog.count({ where: { action: 'pincode.import', actorId: admin.id } })).toBe(1);
  });

  it('only admins can import; a file of only bad rows imports nothing', async () => {
    signInAs(await createUser({ role: 'STAFF' }));
    expect(await pincodeActions.importPincodesAction('pincode,city,state\n')).toMatchObject({ ok: false, message: expect.stringMatching(/access/) });
    expect(await pincodes.importPincodes('pincode,city,state\nxx,y,z', admin)).toMatchObject({ ok: false });
  });
});
