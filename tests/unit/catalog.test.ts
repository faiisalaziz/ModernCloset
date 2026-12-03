import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fileProblem, imageProblem, MAX_IMAGE_BYTES } from '../../src/lib/catalog/image-rules';
import { publishProblems } from '../../src/lib/catalog/publish-rules';
import { buildSku, shortCode, sizeCode, SKU_PATTERN } from '../../src/lib/catalog/sku';
import { issuesToErrors, productInputSchema, variantsInputSchema } from '../../src/lib/catalog/validation';
import { buildMatrix, removalOutcome, type VariantDraft } from '../../src/lib/catalog/variants';
import { discountPercent, paiseToRupeesInput, rupeesToPaise } from '../../src/lib/money';
import { HttpCloudinaryService, cloudinarySignature } from '../../src/server/cloudinary';

describe('money', () => {
  it.each([
    ['1499', 149_900],
    ['1,499.50', 149_950],
    ['₹ 1499.5', 149_950],
    ['0.01', 1],
    [1499, 149_900],
  ] as const)('rupeesToPaise(%s) = %d', (input, paise) => expect(rupeesToPaise(input)).toBe(paise));

  it.each(['', 'abc', '-5', '1.234', '1e3', '12.'])('rejects %j', (input) => expect(rupeesToPaise(input)).toBeNull());

  it('round-trips for form inputs', () => {
    expect(paiseToRupeesInput(149_900)).toBe('1499');
    expect(paiseToRupeesInput(149_905)).toBe('1499.05');
    expect(paiseToRupeesInput(null)).toBe('');
  });

  it('discount %', () => {
    expect(discountPercent(299_900, 199_900)).toBe(33);
    expect(discountPercent(100_000, 100_000)).toBeNull();
    expect(discountPercent(100_000, 120_000)).toBeNull();
    expect(discountPercent(null, 100)).toBeNull();
  });
});

describe('SKU', () => {
  it('builds BRAND-CAT-COLOR-SIZE-NNN', () => {
    expect(buildSku({ brand: 'mc', category: 'jackets', color: 'Black', size: 'M', number: 14 })).toBe('MC-JCK-BLC-M-014');
    expect(buildSku({ brand: 'MC', category: 'bottoms', color: 'Navy', size: '32', number: 7 })).toBe('MC-BTT-NVY-32-007');
  });

  it('short codes and sizes stay SKU-safe', () => {
    expect(shortCode('Tees')).toBe('TSE');
    expect(shortCode('')).toBe('XXX');
    expect(sizeCode('Free Size')).toMatch(/^[A-Z0-9]{1,6}$/);
    expect(sizeCode('xl')).toBe('XL');
    expect(SKU_PATTERN.test(buildSku({ brand: 'MC', category: 'Accessories', color: 'Off-White', size: 'Free Size', number: 1 }))).toBe(true);
  });

  it('SKU pattern rejects lowercase, spaces and edge dashes', () => {
    for (const bad of ['mc-1', 'MC 1', '-MC1', 'MC1-', 'MC_1']) expect(SKU_PATTERN.test(bad)).toBe(false);
  });
});

describe('variant matrix', () => {
  const colors = [
    { id: 'c-black', name: 'Black' },
    { id: 'c-navy', name: 'Navy' },
  ];
  const base = { defaults: { mrp: '2999', price: '1999' }, sku: { brand: 'MC', category: 'jackets', number: 3 } };

  it('makes every colour × size, with defaults and generated SKUs', () => {
    const { variants, removed } = buildMatrix({ ...base, colors, sizes: ['S', 'M', 'L'], existing: [] });
    expect(variants).toHaveLength(6);
    expect(removed).toHaveLength(0);
    expect(variants[0]).toMatchObject({ colorId: 'c-black', size: 'S', mrp: '2999', price: '1999', stock: '0', originalStock: 0, isActive: true, sku: 'MC-JCK-BLC-S-003' });
    expect(new Set(variants.map((v) => v.sku)).size).toBe(6);
  });

  it('keeps edited rows, reports removed ones and ignores duplicate sizes', () => {
    const existing: VariantDraft[] = [
      { id: 'v1', colorId: 'c-black', size: 'M', sku: 'CUSTOM-1', mrp: '3499', price: '2499', stock: '7', originalStock: 7, isActive: true },
      { id: 'v2', colorId: 'c-black', size: 'XL', sku: 'CUSTOM-2', mrp: '3499', price: '2499', stock: '0', originalStock: 0, isActive: true },
    ];
    const { variants, removed } = buildMatrix({ ...base, colors: [colors[0]!], sizes: ['M', 'm', 'L'], existing });
    expect(variants.map((v) => v.size)).toEqual(['M', 'L']);
    expect(variants[0]).toBe(existing[0]); // untouched
    expect(removed.map((v) => v.id)).toEqual(['v2']);
  });

  it('removal: unsaved → drop, sold or stocked → deactivate, otherwise delete', () => {
    expect(removalOutcome({ originalStock: 0 })).toBe('drop');
    expect(removalOutcome({ id: 'a', originalStock: 5 })).toBe('deactivate');
    expect(removalOutcome({ id: 'a', originalStock: 0, ordered: true })).toBe('deactivate');
    expect(removalOutcome({ id: 'a', originalStock: 0 })).toBe('delete');
  });
});

describe('variant validation (price and stock)', () => {
  const row = (over: Record<string, unknown> = {}) => ({ colorId: 'c1', size: 'M', sku: 'MC-JCK-BLC-M-001', mrp: '2999', price: '1999', stock: '5', originalStock: 0, isActive: true, ...over });

  it('accepts a valid row and converts to paise', () => {
    const r = variantsInputSchema.safeParse([row({ sku: 'mc-jck-blc-m-001' })]);
    expect(r.success).toBe(true);
    expect(r.data?.[0]).toMatchObject({ mrp: 299_900, price: 199_900, stock: 5, sku: 'MC-JCK-BLC-M-001' });
  });

  it('price can equal MRP but not exceed it', () => {
    expect(variantsInputSchema.safeParse([row({ price: '2999' })]).success).toBe(true);
    const r = variantsInputSchema.safeParse([row({ price: '3000' })]);
    expect(issuesToErrors(r.error!, 'variants')).toEqual({ 'variants.0.price': 'Price can’t be more than the MRP.' });
  });

  it.each([
    ['negative stock', { stock: '-1' }, 'variants.0.stock'],
    ['fractional stock', { stock: '1.5' }, 'variants.0.stock'],
    ['zero price', { price: '0' }, 'variants.0.price'],
    ['missing MRP', { mrp: '' }, 'variants.0.mrp'],
    ['bad SKU', { sku: 'MC JCK' }, 'variants.0.sku'],
  ])('rejects %s', (_label, over, key) => {
    const r = variantsInputSchema.safeParse([row(over)]);
    expect(r.success).toBe(false);
    expect(Object.keys(issuesToErrors(r.error!, 'variants'))).toContain(key);
  });

  it('rejects duplicate SKUs and duplicate colour+size', () => {
    const r = variantsInputSchema.safeParse([row(), row({ size: 'm', sku: 'OTHER-1' }), row({ size: 'L' })]);
    const errors = issuesToErrors(r.error!, 'variants');
    expect(errors['variants.1.size']).toMatch(/twice/);
    expect(errors['variants.2.sku']).toMatch(/twice/);
  });
});

describe('product validation', () => {
  const base = { name: 'Quilted Puffer', slug: 'quilted-puffer', categoryId: 'cat1' };

  it('accepts a minimal product', () => {
    expect(productInputSchema.safeParse(base).success).toBe(true);
  });

  it('checks slug, default prices and GST', () => {
    const r = productInputSchema.safeParse({ ...base, slug: 'Bad Slug!', defaultMrp: '1000', defaultPrice: '1200', gstRateOverride: '30' });
    const errors = issuesToErrors(r.error!);
    expect(Object.keys(errors).sort()).toEqual(['defaultPrice', 'gstRateOverride', 'slug']);
    expect(productInputSchema.parse({ ...base, gstRateOverride: '5' }).gstRateOverride).toBe(500);
    expect(productInputSchema.parse({ ...base, gstRateOverride: '' }).gstRateOverride).toBeUndefined();
  });
});

describe('publish rules', () => {
  const ok = { imageCount: 1, activeVariantCount: 1, sizeGuideId: 'g1', sizeGuideNote: null, hsnCode: '6109' };

  it('passes with image, active variant and size guide', () => expect(publishProblems(ok)).toEqual([]));
  it('a note instead of a size guide is fine', () => expect(publishProblems({ ...ok, sizeGuideId: null, sizeGuideNote: 'One size' })).toEqual([]));
  it('lists every missing thing', () => {
    expect(publishProblems({ imageCount: 0, activeVariantCount: 0, sizeGuideId: null, sizeGuideNote: '  ', hsnCode: null })).toHaveLength(4);
  });
});

describe('image validation', () => {
  it.each([
    [{ format: 'jpg', bytes: 1000 }, null],
    [{ format: 'JPEG', bytes: 1000 }, null],
    [{ format: 'webp', bytes: MAX_IMAGE_BYTES }, null],
    [{ format: 'png', bytes: MAX_IMAGE_BYTES + 1 }, /5 MB/],
    [{ format: 'gif', bytes: 1000 }, /JPG, PNG and WebP/],
    [{ format: 'pdf', bytes: 1000 }, /JPG, PNG and WebP/],
    [{ format: 'jpg', bytes: 0 }, /empty/],
    [{ format: 'jpg', bytes: 1000, resourceType: 'video' }, /Only images/],
  ])('%j', (asset, expected) => {
    const problem = imageProblem(asset);
    if (expected === null) expect(problem).toBeNull();
    else expect(problem).toMatch(expected);
  });

  it('browser pre-check uses the MIME type and size', () => {
    expect(fileProblem({ type: 'image/png', size: 10 })).toBeNull();
    expect(fileProblem({ type: 'image/svg+xml', size: 10 })).toMatch(/JPG/);
    expect(fileProblem({ type: 'image/jpeg', size: MAX_IMAGE_BYTES + 1 })).toMatch(/5 MB/);
  });
});

describe('Cloudinary signing', () => {
  it('signs sorted params + secret with SHA-1', () => {
    const expected = createHash('sha1').update('folder=a/b&timestamp=1700000000secret').digest('hex');
    expect(cloudinarySignature({ timestamp: 1700000000, folder: 'a/b', empty: '' }, 'secret')).toBe(expected);
  });

  it('signed uploads only allow jpg/png/webp and never expose the secret', () => {
    const service = new HttpCloudinaryService('demo', 'key123', 'shh-secret');
    const { uploadUrl, fields } = service.signUpload('modern-closet/products/p1');
    expect(uploadUrl).toBe('https://api.cloudinary.com/v1_1/demo/image/upload');
    expect(fields.allowed_formats).toBe('jpg,png,webp');
    expect(fields.api_key).toBe('key123');
    expect(JSON.stringify(fields)).not.toContain('shh-secret');
    const { signature, ...rest } = fields;
    const signed = Object.fromEntries(Object.entries(rest).filter(([k]) => k !== 'api_key'));
    expect(signature).toBe(cloudinarySignature(signed, 'shh-secret'));
  });

  it('verifies upload response signatures', () => {
    const service = new HttpCloudinaryService('demo', 'key', 'secret');
    const good = cloudinarySignature({ public_id: 'x/y', version: 123 }, 'secret');
    expect(service.verifyUploadSignature('x/y', 123, good)).toBe(true);
    expect(service.verifyUploadSignature('x/z', 123, good)).toBe(false);
    expect(service.verifyUploadSignature('x/y', 123, '')).toBe(false);
    expect(new HttpCloudinaryService('', '', '').verifyUploadSignature('x/y', 123, good)).toBe(false);
  });
});
