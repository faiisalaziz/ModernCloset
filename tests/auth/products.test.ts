import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import { db } from '../../src/lib/db';
import { setCloudinary, type CloudinaryAsset, type CloudinaryService } from '../../src/server/cloudinary';
import { RUN, cleanup, createUser } from './helpers';

// ── Fakes: session, redirect, Cloudinary ──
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

const assets = new Map<string, CloudinaryAsset>();
const destroyed: string[] = [];
const fakeCloudinary: CloudinaryService = {
  configured: () => true,
  signUpload: (folder) => ({ uploadUrl: 'https://example.test/upload', fields: { folder, signature: 'sig' } }),
  verifyUploadSignature: (_id, _v, signature) => signature === 'valid',
  getAsset: async (publicId) => assets.get(publicId) ?? null,
  destroy: async (publicId) => {
    destroyed.push(publicId);
  },
};
setCloudinary(fakeCloudinary);

const products = await import('../../src/server/catalog/products');
const images = await import('../../src/server/catalog/images');
const actions = await import('../../src/app/admin/products/actions');

// ── Test data ──
const slugPrefix = `t-${RUN.toLowerCase()}`;
let categoryId = '';
let black = '';
let navy = '';
let admin: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  admin = await createUser({ role: 'ADMIN' });
  categoryId = (await db.category.create({ data: { name: `Test ${RUN}`, slug: `${slugPrefix}-cat` } })).id;
  black = (await db.color.create({ data: { name: `Black ${RUN}`, hex: '#000000' } })).id;
  navy = (await db.color.create({ data: { name: `Navy ${RUN}`, hex: '#000080' } })).id;
});

afterAll(async () => {
  const ps = await db.product.findMany({ where: { slug: { startsWith: slugPrefix } }, select: { id: true } });
  const ids = ps.map((p) => p.id);
  const orders = await db.order.findMany({ where: { orderNumber: { startsWith: `T-${RUN}` } }, select: { id: true } });
  await db.payment.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } });
  await db.order.deleteMany({ where: { id: { in: orders.map((o) => o.id) } } });
  await db.stockMovement.deleteMany({ where: { variant: { productId: { in: ids } } } });
  await db.product.deleteMany({ where: { id: { in: ids } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { entity: 'Color', entityId: { in: [black, navy] } }] } });
  await db.color.deleteMany({ where: { name: { endsWith: RUN } } });
  await db.category.deleteMany({ where: { id: categoryId } });
  await cleanup();
});

beforeEach(() => {
  session = null;
});

const signInAs = (u: { id: string; role: Session['user']['role']; sessionVersion: number }) => {
  session = { user: { id: u.id, role: u.role, email: 'x@example.com' }, sessionVersion: u.sessionVersion, expires: new Date(Date.now() + 60_000).toISOString() };
};

let n = 0;
async function newProduct(over: Record<string, unknown> = {}) {
  n++;
  const r = await products.createProduct({ name: `Puffer ${n}`, slug: `${slugPrefix}-p${n}`, categoryId, defaultMrp: '2999', defaultPrice: '1999', ...over }, admin);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return db.product.findUniqueOrThrow({ where: { id: r.id } });
}

const fields = (p: { name: string; slug: string; categoryId: string }, over: Record<string, unknown> = {}) => ({ name: p.name, slug: p.slug, categoryId: p.categoryId, status: 'DRAFT', ...over });
const variant = (over: Record<string, unknown> = {}) => ({ colorId: black, size: 'M', sku: `T${RUN}-${++n}`.toUpperCase(), mrp: '2999', price: '1999', stock: '0', originalStock: 0, isActive: true, ...over });

async function saveVariants(productId: string, list: Record<string, unknown>[], over: Record<string, unknown> = {}) {
  const p = await db.product.findUniqueOrThrow({ where: { id: productId } });
  return products.updateProduct(productId, fields(p, over), list, p.updatedAt.toISOString(), admin);
}

const loadVariants = (productId: string) => db.productVariant.findMany({ where: { productId }, orderBy: { createdAt: 'asc' } });
const asDraft = (v: { id: string; colorId: string; size: string; sku: string; mrp: number; price: number; stock: number; isActive: boolean }) => ({
  id: v.id,
  colorId: v.colorId,
  size: v.size,
  sku: v.sku,
  mrp: String(v.mrp / 100),
  price: String(v.price / 100),
  stock: String(v.stock),
  originalStock: v.stock,
  isActive: v.isActive,
});

// ─────────────────────────────────────────────

describe('permissions', () => {
  it('customers and logged-out users can’t use any product action', async () => {
    for (const who of [null, await createUser({ role: 'CUSTOMER' })]) {
      if (who) signInAs(who);
      else session = null;
      const fd = new FormData();
      fd.set('name', 'Hack');
      expect(await actions.saveProductAction({}, fd)).toMatchObject({ ok: false });
      expect(await actions.bulkStatusAction({}, fd)).toMatchObject({ ok: false });
      expect(await actions.deleteProductAction('x')).toMatchObject({ ok: false });
      expect(await actions.duplicateProductAction('x')).toMatchObject({ ok: false });
      expect(await actions.requestUploadAction('x')).toMatchObject({ ok: false });
      expect(await actions.attachImageAction('x', { publicId: 'a', version: 1, signature: 'valid' })).toMatchObject({ ok: false });
      expect(await actions.deleteImageAction('x', 'y')).toMatchObject({ ok: false });
      expect(await actions.createColorAction('Pink', '#ff00ff')).toMatchObject({ ok: false });
    }
  });

  it('staff can create products (products.manage)', async () => {
    signInAs(await createUser({ role: 'STAFF' }));
    const fd = new FormData();
    fd.set('name', 'Staff tee');
    fd.set('slug', `${slugPrefix}-staff`);
    fd.set('categoryId', categoryId);
    await expect(actions.saveProductAction({}, fd)).rejects.toMatchObject({ url: expect.stringMatching(/^\/admin\/products\/\w+\?created=1$/) });
  });
});

describe('create and update', () => {
  it('creates a draft with a SKU number and an audit entry', async () => {
    const p = await newProduct({ status: 'PUBLISHED' });
    expect(p.status).toBe('DRAFT'); // never published on create
    expect(p.skuNumber).toBeGreaterThan(0);
    expect(p.defaultMrp).toBe(299_900);
    expect(await db.auditLog.count({ where: { entityId: p.id, action: 'product.create', actorId: admin.id } })).toBe(1);
  });

  it('skips SKU numbers already used by products made outside the counter (demo data, imports)', async () => {
    const { _max } = await db.product.aggregate({ _max: { skuNumber: true } });
    const taken = (_max.skuNumber ?? 0) + 7;
    await db.product.create({ data: { name: 'Imported', slug: `${slugPrefix}-imported`, categoryId, skuNumber: taken } });
    const p = await newProduct();
    expect(p.skuNumber).toBe(taken + 1);
    expect((await newProduct()).skuNumber).toBe(taken + 2);
  });

  it('rejects a duplicate slug', async () => {
    const p = await newProduct();
    const r = await products.createProduct({ name: 'Other', slug: p.slug, categoryId }, admin);
    expect(r).toMatchObject({ ok: false, errors: { slug: expect.stringMatching(/already/) } });
  });

  it('saves variants, writes a StockMovement for opening stock, and audits', async () => {
    const p = await newProduct();
    const r = await saveVariants(p.id, [variant({ stock: '10' }), variant({ colorId: navy, stock: '0' })]);
    expect(r.ok).toBe(true);
    const vs = await loadVariants(p.id);
    expect(vs).toHaveLength(2);
    const moves = await db.stockMovement.findMany({ where: { variantId: { in: vs.map((v) => v.id) } } });
    expect(moves).toEqual([expect.objectContaining({ change: 10, reason: 'RESTOCK', createdById: admin.id })]);
    expect(await db.auditLog.count({ where: { entityId: p.id, action: 'product.update' } })).toBe(1);
  });

  it('server rejects price above MRP and negative stock', async () => {
    const p = await newProduct();
    const r = await saveVariants(p.id, [variant({ price: '3500' }), variant({ colorId: navy, stock: '-2' })]);
    expect(r).toMatchObject({ ok: false, errors: { 'variants.0.price': expect.any(String), 'variants.1.stock': expect.any(String) } });
    expect(await loadVariants(p.id)).toHaveLength(0);
  });

  it('rejects a SKU another product uses', async () => {
    const a = await newProduct();
    const sku = `DUP-${RUN}`.toUpperCase();
    expect((await saveVariants(a.id, [variant({ sku })])).ok).toBe(true);
    const b = await newProduct();
    expect(await saveVariants(b.id, [variant({ sku })])).toMatchObject({ ok: false, errors: { 'variants.0.sku': expect.stringMatching(/Another product/) } });
  });

  it('applies stock edits as a change, so sales during editing are kept', async () => {
    const p = await newProduct();
    await saveVariants(p.id, [variant({ stock: '10' })]);
    const [v] = await loadVariants(p.id);
    const formRow = asDraft(v!); // form opened with stock 10
    await db.productVariant.update({ where: { id: v!.id }, data: { stock: { decrement: 3 } } }); // 3 sold meanwhile
    expect((await saveVariants(p.id, [{ ...formRow, stock: '15' }])).ok).toBe(true); // admin adds 5
    expect((await db.productVariant.findUniqueOrThrow({ where: { id: v!.id } })).stock).toBe(12);
    const moves = await db.stockMovement.findMany({ where: { variantId: v!.id }, orderBy: { createdAt: 'asc' } });
    expect(moves.map((m) => m.change)).toEqual([10, 5]);
  });

  it('refuses a stock cut that would go below zero', async () => {
    const p = await newProduct();
    await saveVariants(p.id, [variant({ stock: '2' })]);
    const [v] = await loadVariants(p.id);
    const formRow = asDraft(v!);
    await db.productVariant.update({ where: { id: v!.id }, data: { stock: 0 } }); // sold out meanwhile
    const r = await saveVariants(p.id, [{ ...formRow, stock: '0' }]); // admin tries -2
    expect(r).toMatchObject({ ok: false, errors: { 'variants.0.stock': expect.stringMatching(/Only 0 in stock/) } });
  });

  it('detects two admins editing the same product', async () => {
    const p = await newProduct();
    const opened = p.updatedAt.toISOString();
    expect((await products.updateProduct(p.id, fields(p, { name: 'First save' }), [], opened, admin)).ok).toBe(true);
    const second = await products.updateProduct(p.id, fields(p, { name: 'Second save' }), [], opened, admin);
    expect(second).toMatchObject({ ok: false, conflict: true, message: expect.stringMatching(/after you opened it/) });
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).name).toBe('First save');
  });

  it('removing a size: deactivated when it has stock, deleted when it never mattered', async () => {
    const p = await newProduct();
    await saveVariants(p.id, [variant({ size: 'S', stock: '4' }), variant({ size: 'L', stock: '0' }), variant({ size: 'XL', stock: '0' })]);
    const [s, , xl] = await loadVariants(p.id);
    const r = await saveVariants(p.id, [asDraft(xl!)]); // remove S (stocked) and L (empty)
    expect(r).toMatchObject({ ok: true, notices: [expect.stringMatching(/deactivated/)] });
    const left = await loadVariants(p.id);
    expect(left.map((v) => [v.size, v.isActive])).toEqual([
      ['S', false],
      ['XL', true],
    ]);
    expect(left.find((v) => v.id === s!.id)?.stock).toBe(4);
  });

  it('warns when a price changes on items already in carts', async () => {
    const p = await newProduct();
    await saveVariants(p.id, [variant()]);
    const [v] = await loadVariants(p.id);
    const cart = await db.cart.create({ data: { sessionId: `t-${RUN}-${n}` } });
    await db.cartItem.create({ data: { cartId: cart.id, variantId: v!.id, quantity: 1, priceSeen: v!.price } });
    const r = await saveVariants(p.id, [{ ...asDraft(v!), price: '1799' }]);
    expect(r).toMatchObject({ ok: true, notices: [expect.stringMatching(/1 cart/)] });
    await db.cart.delete({ where: { id: cart.id } });
  });
});

describe('publish rules', () => {
  it('can’t publish without image, active variant and size guide/note', async () => {
    const p = await newProduct();
    const r = await products.setProductsStatus([p.id], 'PUBLISHED', admin);
    expect(r.updated).toBe(0);
    expect(r.failed[0]?.problems).toHaveLength(4);

    await saveVariants(p.id, [variant()], { sizeGuideNote: 'One size', hsnCode: '6109' });
    await db.productImage.create({ data: { productId: p.id, url: 'https://res.cloudinary.com/x/image/upload/a.jpg', publicId: `t/${p.id}/a` } });
    expect(await products.setProductsStatus([p.id], 'PUBLISHED', admin)).toEqual({ updated: 1, failed: [] });
    expect(await db.auditLog.count({ where: { entityId: p.id, action: 'product.status' } })).toBe(1);
  });

  it('the form can’t deactivate the last variant of a published product', async () => {
    const p = await newProduct();
    await saveVariants(p.id, [variant()], { sizeGuideNote: 'One size', hsnCode: '6109' });
    await db.productImage.create({ data: { productId: p.id, url: 'u', publicId: `t/${p.id}/b` } });
    await products.setProductsStatus([p.id], 'PUBLISHED', admin);
    const [v] = await loadVariants(p.id);
    const r = await saveVariants(p.id, [{ ...asDraft(v!), isActive: false }], { status: 'PUBLISHED', sizeGuideNote: 'One size', hsnCode: '6109' });
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/active variant/) });
  });
});

describe('archive, delete, duplicate', () => {
  async function orderFor(variantId: string) {
    const address = { fullName: 'T', line1: '1', city: 'Pune', state: 'MH', pincode: '411001' };
    return db.order.create({
      data: {
        orderNumber: `T-${RUN}-${++n}`,
        email: 'o@example.com',
        phone: '9999999999',
        subtotal: 1000,
        grandTotal: 1000,
        shippingAddress: address,
        billingAddress: address,
        items: { create: { variantId, productName: 'P', sku: 'S', size: 'M', colorName: 'Black', unitPrice: 1000, quantity: 1, lineTotal: 1000, gstRate: 500, gstAmount: 48, cgstAmount: 24, sgstAmount: 24 } },
      },
    });
  }

  it('an ordered product can only be archived', async () => {
    const p = await newProduct();
    await saveVariants(p.id, [variant()]);
    const [v] = await loadVariants(p.id);
    await orderFor(v!.id);
    expect(await products.deleteProduct(p.id, admin)).toMatchObject({ ok: false, message: expect.stringMatching(/only be archived/) });
    expect((await products.setProductsStatus([p.id], 'ARCHIVED', admin)).updated).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: p.id, action: 'product.archive' } })).toBe(1);
  });

  it('a never-ordered product can be deleted (stock history included) and its images leave Cloudinary', async () => {
    const p = await newProduct();
    await saveVariants(p.id, [variant({ stock: '3' })]);
    await db.productImage.create({ data: { productId: p.id, url: 'u', publicId: `only/${p.id}` } });
    expect(await products.deleteProduct(p.id, admin)).toEqual({ ok: true });
    expect(await db.product.findUnique({ where: { id: p.id } })).toBeNull();
    expect(destroyed).toContain(`only/${p.id}`);
    expect(await db.auditLog.count({ where: { entityId: p.id, action: 'product.delete' } })).toBe(1);
  });

  it('duplicate copies everything except slug, SKUs and stock', async () => {
    const p = await newProduct({ fabric: 'Nylon', sizeGuideNote: 'One size' });
    await saveVariants(p.id, [variant({ stock: '9' }), variant({ colorId: navy, stock: '2' })], { fabric: 'Nylon', sizeGuideNote: 'One size' });
    await db.productImage.create({ data: { productId: p.id, url: 'u', publicId: `shared/${p.id}`, alt: 'Front' } });

    const r = await products.duplicateProduct(p.id, admin);
    if (!r.ok) throw new Error(r.message);
    const copy = await db.product.findUniqueOrThrow({ where: { id: r.id }, include: { variants: true, images: true } });
    const original = await db.product.findUniqueOrThrow({ where: { id: p.id }, include: { variants: true } });

    expect(copy).toMatchObject({ status: 'DRAFT', slug: `${p.slug}-copy`, fabric: 'Nylon', sizeGuideNote: 'One size', categoryId });
    expect(copy.skuNumber).not.toBe(original.skuNumber);
    expect(copy.variants).toHaveLength(2);
    expect(copy.variants.every((v) => v.stock === 0)).toBe(true);
    expect(copy.variants.map((v) => v.sku).some((s) => original.variants.some((o) => o.sku === s))).toBe(false);
    expect(copy.images).toEqual([expect.objectContaining({ publicId: `shared/${p.id}`, alt: 'Front' })]);

    // Shared file: deleting the copy's image must NOT delete it from Cloudinary.
    const before = destroyed.length;
    expect(await images.deleteImage(copy.id, copy.images[0]!.id, admin)).toMatchObject({ ok: true });
    expect(destroyed.length).toBe(before);
  });
});

describe('images', () => {
  async function upload(productId: string, publicId: string, asset: Partial<CloudinaryAsset>, signature = 'valid') {
    assets.set(publicId, { publicId, version: 1, format: 'jpg', bytes: 1000, width: 800, height: 1000, secureUrl: `https://res.cloudinary.com/demo/image/upload/${publicId}.jpg`, resourceType: 'image', ...asset });
    return images.attachImage(productId, { publicId, version: 1, signature }, admin);
  }

  it('saves a verified jpg/png/webp up to 5 MB, in order', async () => {
    const p = await newProduct();
    const folder = images.productFolder(p.id);
    expect(await upload(p.id, `${folder}/a`, { format: 'webp' })).toMatchObject({ ok: true });
    expect(await upload(p.id, `${folder}/b`, { format: 'png', bytes: 5 * 1024 * 1024 })).toMatchObject({ ok: true });
    const saved = await db.productImage.findMany({ where: { productId: p.id }, orderBy: { position: 'asc' } });
    expect(saved.map((i) => [i.position, i.format])).toEqual([
      [0, 'webp'],
      [1, 'png'],
    ]);
    expect(await db.auditLog.count({ where: { entityId: p.id, action: 'product.image.add' } })).toBe(2);
  });

  it('rejects bad signatures, other folders, wrong formats and big files (and deletes the upload)', async () => {
    const p = await newProduct();
    const folder = images.productFolder(p.id);
    expect(await upload(p.id, `${folder}/sig`, {}, 'forged')).toMatchObject({ ok: false, message: expect.stringMatching(/verified/) });
    expect(await upload(p.id, `modern-closet/products/other/x`, {})).toMatchObject({ ok: false, message: expect.stringMatching(/different product/) });
    expect(await upload(p.id, `${folder}/doc`, { format: 'pdf' })).toMatchObject({ ok: false, message: expect.stringMatching(/JPG, PNG and WebP/) });
    expect(await upload(p.id, `${folder}/huge`, { bytes: 6 * 1024 * 1024 })).toMatchObject({ ok: false, message: expect.stringMatching(/5 MB/) });
    expect(destroyed).toEqual(expect.arrayContaining([`${folder}/doc`, `${folder}/huge`]));
    expect(await db.productImage.count({ where: { productId: p.id } })).toBe(0);
  });

  it('reorders, sets alt text and colour; delete renumbers and removes from Cloudinary', async () => {
    const p = await newProduct();
    const folder = images.productFolder(p.id);
    await upload(p.id, `${folder}/1`, {});
    await upload(p.id, `${folder}/2`, {});
    const [one, two] = await db.productImage.findMany({ where: { productId: p.id }, orderBy: { position: 'asc' } });

    expect(
      await images.saveImages(
        p.id,
        [
          { id: two!.id, alt: 'Back view', colorId: black },
          { id: one!.id, alt: '', colorId: null },
        ],
        admin,
      ),
    ).toEqual({ ok: true });
    expect((await db.productImage.findUniqueOrThrow({ where: { id: two!.id } })).position).toBe(0); // new cover

    expect(await images.deleteImage(p.id, two!.id, admin)).toMatchObject({ ok: true });
    expect((await db.productImage.findUniqueOrThrow({ where: { id: one!.id } })).position).toBe(0);
    expect(destroyed).toContain(`${folder}/2`);
  });
});
