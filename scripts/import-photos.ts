// One-off import of the first real product photos (WhatsApp batch, 5 Dec 2026), through the same code the admin
// uses: createProduct → signed Cloudinary upload → attachImage (re-checked with Cloudinary) → saveImages (colour,
// alt, order) → updateProduct (variants + publish rules). Every step is audited as the first ADMIN account.
//
//   npm run import:photos -- "<folder with the photos>"            add the products (skips slugs that exist)
//   npm run import:photos -- "<folder>" --archive-demo             also archive the 9 demo products
//
// PRICES ARE PLACEHOLDERS (marked below): change them in Admin › Products. Stock: 5 per size. HSN codes are a
// best guess (6201 woven jackets, 6110 knitted hoodies): confirm with the CA.
import 'dotenv/config';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '../src/lib/db';
import { buildSku } from '../src/lib/catalog/sku';
import { getCloudinary } from '../src/server/cloudinary';
import { createColor } from '../src/server/catalog/colors';
import { attachImage, requestUpload, saveImages } from '../src/server/catalog/images';
import { createProduct, setProductsStatus, updateProduct, type Actor } from '../src/server/catalog/products';
import { getSettings } from '../src/server/settings';

const SIZES = ['S', 'M', 'L', 'XL'];
const STOCK_PER_SIZE = 5;
const DEMO_SLUGS = [
  'arctic-puffer-jacket',
  'classic-bomber-jacket',
  'everyday-hoodie',
  'essential-crew-tee',
  'heavyweight-pocket-tee',
  'oxford-button-down-shirt',
  'straight-fit-jeans',
  'tapered-chino-trousers',
  'essentials-leather-belt',
];

const photo = (time: string, n?: number) => `WhatsApp Image 2026-12-05 at ${time} AM${n ? ` (${n})` : ''}.jpeg`;

type Colour = { name: string; hex: string; photos: string[] };
type Item = {
  slug: string;
  name: string;
  category: string;
  hsn: string;
  /** PLACEHOLDER prices in rupees. */
  price: number;
  mrp: number;
  fabric: string;
  fit: string;
  description: string;
  colours: Colour[];
};

const ITEMS: Item[] = [
  {
    slug: 'zip-up-fleece-hoodie',
    name: 'Zip-Up Fleece Hoodie',
    category: 'hoodies',
    hsn: '6110',
    price: 1999,
    mrp: 2499,
    fabric: 'Brushed cotton-blend fleece',
    fit: 'Relaxed',
    description: 'A heavyweight full-zip hoodie in soft brushed fleece, with a roomy hood and front pockets. The one you reach for every day.',
    colours: [
      { name: 'Grey Melange', hex: '#a7a7a5', photos: [photo('6.23.28')] },
      { name: 'Brown', hex: '#5a3a2a', photos: [photo('6.23.29', 1), photo('6.23.28', 1), photo('6.23.29')] },
      { name: 'Bottle Green', hex: '#1f5a46', photos: [photo('6.23.29', 2)] },
    ],
  },
  {
    slug: 'studded-military-denim-jacket',
    name: 'Studded Military Denim Jacket',
    category: 'jackets',
    hsn: '6201',
    price: 3499,
    mrp: 4499,
    fabric: 'Washed cotton denim',
    fit: 'Regular',
    description: 'Vintage-wash denim with a military front: rows of metal studs and cord loops across the chest. A statement jacket over a plain tee.',
    colours: [{ name: 'Washed Blue', hex: '#5d7389', photos: [photo('6.23.30'), photo('6.23.33')] }],
  },
  {
    slug: 'suede-touch-zip-jacket',
    name: 'Suede-Touch Zip Jacket',
    category: 'jackets',
    hsn: '6201',
    price: 2999,
    mrp: 3799,
    fabric: 'Brushed suede-touch fabric',
    fit: 'Regular',
    description: 'A clean zip-front jacket with a shirt collar, snap cuffs and a soft brushed finish that looks like suede.',
    colours: [
      { name: 'Dark Brown', hex: '#3b2c25', photos: [photo('6.23.33', 1), photo('6.23.35')] },
      { name: 'Taupe', hex: '#8f8069', photos: [photo('6.23.34', 1)] },
      { name: 'Charcoal', hex: '#4a4846', photos: [photo('6.23.33', 2), photo('6.23.34')] },
    ],
  },
  {
    slug: 'denim-panel-track-jacket',
    name: 'Denim-Panel Track Jacket',
    category: 'jackets',
    hsn: '6201',
    price: 2799,
    mrp: 3499,
    fabric: 'Nylon shell with washed denim panels',
    fit: 'Oversized',
    description: 'A light track jacket with washed denim inserts at the collar, chest and sleeves, and an elasticated hem.',
    colours: [
      { name: 'Black', hex: '#1c1c1c', photos: [photo('6.23.35', 1), photo('6.23.36')] },
      { name: 'Grey', hex: '#6d6a70', photos: [photo('6.23.36', 1), photo('6.23.37')] },
    ],
  },
  {
    slug: 'buckle-front-washed-denim-jacket',
    name: 'Buckle-Front Washed Denim Jacket',
    category: 'jackets',
    hsn: '6201',
    price: 2999,
    mrp: 3799,
    fabric: 'Washed cotton denim',
    fit: 'Oversized',
    description: 'Washed black denim with metal clip buckles down the front instead of buttons, and a gathered hem.',
    colours: [{ name: 'Washed Black', hex: '#3a3d42', photos: [photo('6.23.38')] }],
  },
  {
    slug: 'cropped-faux-leather-jacket',
    name: 'Cropped Faux-Leather Jacket',
    category: 'jackets',
    hsn: '6201',
    price: 3299,
    mrp: 4299,
    fabric: 'Faux leather (PU)',
    fit: 'Cropped',
    description: 'A short, boxy faux-leather jacket in off-white with a point collar and snap cuffs.',
    colours: [{ name: 'Off-White', hex: '#e7e3da', photos: [photo('6.23.43'), photo('6.23.42', 2)] }],
  },
  {
    slug: 'oversized-faux-leather-jacket',
    name: 'Oversized Faux-Leather Jacket',
    category: 'jackets',
    hsn: '6201',
    price: 3499,
    mrp: 4499,
    fabric: 'Faux leather (PU)',
    fit: 'Oversized',
    description: 'A relaxed faux-leather jacket with dropped shoulders, a drawcord hem and a soft, lived-in finish.',
    colours: [
      { name: 'Brown', hex: '#5a3a2a', photos: [photo('6.23.43', 1), photo('6.23.43', 2)] },
      { name: 'Black', hex: '#1c1c1c', photos: [photo('6.23.44', 1), photo('6.23.43', 3), photo('6.23.44')] },
    ],
  },
  {
    slug: 'ombre-puffer-jacket',
    name: 'Ombré Puffer Jacket',
    category: 'puffers',
    hsn: '6201',
    price: 3999,
    mrp: 4999,
    fabric: 'Nylon shell, polyester fill',
    fit: 'Regular',
    description: 'A warm stand-collar puffer with a soft colour fade from top to bottom, zip pockets and elasticated cuffs.',
    colours: [
      { name: 'Olive Brown', hex: '#7a6a3c', photos: [photo('6.23.45', 1), photo('6.23.45')] },
      { name: 'Sage Green', hex: '#5f7d6a', photos: [photo('6.23.46', 1), photo('6.23.45', 2), photo('6.23.46')] },
      { name: 'Stone Grey', hex: '#9a9a8c', photos: [photo('6.23.44', 2)] },
    ],
  },
  {
    slug: 'varsity-padded-jacket',
    name: 'Varsity Padded Jacket',
    category: 'bombers',
    hsn: '6201',
    price: 3499,
    mrp: 4299,
    fabric: 'Nylon shell, light padding',
    fit: 'Regular',
    description: 'A padded varsity-style jacket in khaki with white panels, striped rib trims and snap front.',
    colours: [{ name: 'Khaki', hex: '#9c8a5e', photos: [photo('6.23.47', 2), photo('6.23.47', 3), photo('6.23.47', 1), photo('6.23.47')] }],
  },
  {
    slug: 'puffer-gilet',
    name: 'Puffer Gilet',
    category: 'puffers',
    hsn: '6201',
    price: 2499,
    mrp: 2999,
    fabric: 'Textured nylon shell, polyester fill',
    fit: 'Regular',
    description: 'A sleeveless quilted gilet with a high collar and zip pockets: easy to layer over a hoodie or knit.',
    // Photo 6.23.48 (2) is left out: it shows another brand's label.
    colours: [{ name: 'Beige', hex: '#d6cfc2', photos: [photo('6.23.49'), photo('6.23.48', 1), photo('6.23.48')] }],
  },
  {
    slug: 'fleece-panel-zip-jacket',
    name: 'Fleece-Panel Zip Jacket',
    category: 'jackets',
    hsn: '6201',
    price: 2799,
    mrp: 3499,
    fabric: 'Scuba knit with sherpa-fleece front panels',
    fit: 'Regular',
    description: 'A funnel-neck zip jacket with a cosy sherpa front panel set into a smooth knit body. Two-way zip.',
    colours: [
      { name: 'Charcoal', hex: '#4a4846', photos: [photo('6.23.50', 1)] },
      { name: 'Cream', hex: '#ece6d8', photos: [photo('6.23.50', 2)] },
      { name: 'Slate', hex: '#5d6070', photos: [photo('6.23.50')] },
      { name: 'Taupe', hex: '#8f8069', photos: [photo('6.23.51')] },
    ],
  },
];

function fail(message: string): never {
  throw new Error(message);
}

async function colourId(c: Colour, actor: Actor): Promise<string> {
  const existing = await db.color.findFirst({ where: { name: { equals: c.name, mode: 'insensitive' } } });
  if (existing) return existing.id;
  const made = await createColor({ name: c.name, hex: c.hex }, actor);
  return made.ok ? made.color.id : fail(`Colour ${c.name}: ${made.message ?? JSON.stringify(made.errors)}`);
}

/** Uploads one file the way the browser does (signed, into this product's folder), then attaches it. */
async function upload(productId: string, file: string, actor: Actor): Promise<string> {
  const signed = await requestUpload(productId);
  if (!signed.ok) fail(signed.message);
  const form = new FormData();
  for (const [k, v] of Object.entries(signed.upload.fields)) form.append(k, v);
  form.append('file', new Blob([readFileSync(file)], { type: 'image/jpeg' }), 'photo.jpg');
  const res = await fetch(signed.upload.uploadUrl, { method: 'POST', body: form });
  const body = (await res.json()) as { public_id?: string; version?: number; signature?: string; error?: { message: string } };
  if (!res.ok || !body.public_id) fail(`Cloudinary upload failed: ${body.error?.message ?? res.status}`);
  const attached = await attachImage(productId, { publicId: body.public_id, version: body.version, signature: body.signature }, actor);
  return attached.ok ? attached.image.id : fail(attached.message);
}

async function importItem(item: Item, dir: string, actor: Actor, skuBrand: string) {
  if (await db.product.findUnique({ where: { slug: item.slug } })) {
    console.log(`  skip ${item.slug} (already there)`);
    return;
  }
  for (const c of item.colours) for (const f of c.photos) if (!statSync(join(dir, f), { throwIfNoEntry: false })) fail(`Missing photo: ${f}`);
  const category = (await db.category.findUnique({ where: { slug: item.category } })) ?? fail(`No category "${item.category}"`);

  const product = {
    name: item.name,
    slug: item.slug,
    categoryId: category.id,
    status: 'DRAFT',
    description: item.description,
    fabric: item.fabric,
    fit: item.fit,
    careInstructions: 'Gentle machine wash cold or dry clean. Do not tumble dry.',
    defaultMrp: String(item.mrp),
    defaultPrice: String(item.price),
    hsnCode: item.hsn,
    sizeGuideNote: 'True to size. If between sizes, size up for a relaxed fit.',
  };
  const created = await createProduct(product, actor);
  if (!created.ok) fail(`${item.slug}: ${created.message} ${JSON.stringify(created.errors ?? {})}`);
  const id = created.id;

  // Photos: in order, first photo of the first colour = cover; each tagged with its colour.
  const images: { id: string; alt: string; colorId: string }[] = [];
  const variants = [];
  const { skuNumber } = await db.product.findUniqueOrThrow({ where: { id }, select: { skuNumber: true } });
  for (const c of item.colours) {
    const cid = await colourId(c, actor);
    for (const f of c.photos) images.push({ id: await upload(id, join(dir, f), actor), alt: `${item.name} in ${c.name.toLowerCase()}`, colorId: cid });
    for (const size of SIZES) {
      variants.push({
        colorId: cid,
        size,
        sku: buildSku({ brand: skuBrand, category: item.category, color: c.name, size, number: skuNumber ?? 0 }),
        mrp: String(item.mrp),
        price: String(item.price),
        stock: String(STOCK_PER_SIZE),
      });
    }
  }
  const saved = await saveImages(id, images, actor);
  if (!saved.ok) fail(`${item.slug} images: ${saved.message}`);

  const { updatedAt } = await db.product.findUniqueOrThrow({ where: { id }, select: { updatedAt: true } });
  const published = await updateProduct(id, { ...product, status: 'PUBLISHED' }, variants, updatedAt.toISOString(), actor);
  if (!published.ok) fail(`${item.slug} publish: ${published.message} ${JSON.stringify(published.errors ?? {})}`);
  console.log(`  added ${item.name}: ${item.colours.length} colour(s), ${images.length} photo(s), ${variants.length} variants`);
}

async function main() {
  const dir = process.argv[2] ?? fail('Usage: npm run import:photos -- "<photo folder>" [--archive-demo]');
  if (!getCloudinary().configured()) fail('Cloudinary keys are missing from .env.');
  const admin = (await db.user.findFirst({ where: { role: 'ADMIN', deletedAt: null }, orderBy: { createdAt: 'asc' } })) ?? fail('No ADMIN account: run npm run create-admin first.');
  const actor: Actor = { id: admin.id, name: `${admin.name ?? 'Admin'} (photo import)`, email: admin.email };
  const settings = await getSettings();

  console.log(`Importing ${ITEMS.length} products from ${dir}`);
  for (const item of ITEMS) await importItem(item, dir, actor, settings['catalog.skuBrand']);

  if (process.argv.includes('--archive-demo')) {
    const demo = await db.product.findMany({ where: { slug: { in: DEMO_SLUGS }, status: { not: 'ARCHIVED' } }, select: { id: true } });
    const r = await setProductsStatus(
      demo.map((p) => p.id),
      'ARCHIVED',
      actor,
    );
    console.log(`Archived ${r.updated} demo product(s).`);
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
