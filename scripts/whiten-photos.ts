// Product photos on a pure white background, garment untouched: Cloudinary AI Background Removal (add-on, must
// be enabled in the Cloudinary console) cuts the garment out, then it is trimmed, centred with an even white
// margin on a 4:5 white card and stored as a plain JPG. Each photo is processed once (the add-on is metered).
//
//   npm run whiten:photos -- review <outDir> [count]   make white versions (default: the first 4 covers) and save
//                                                        before/after JPGs in <outDir> to look at. Changes nothing.
//   npm run whiten:photos -- apply <outDir>            white versions for every product photo that has none yet,
//                                                        then swap them in (same colour, alt and order) and delete
//                                                        the old photo from Cloudinary.
//
// Work files live under <CLOUDINARY_FOLDER>/bg-work/ and are deleted after the swap. Photos already white
// (exactly 1600×2000, the size this script makes) are skipped, so the script can be re-run safely.
import 'dotenv/config';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '../src/lib/db';
import { cloudinaryApiBase, cloudinaryFolder, cloudinarySignature, getCloudinary } from '../src/server/cloudinary';
import { attachImage, deleteImage, requestUpload, saveImages } from '../src/server/catalog/images';
import type { Actor } from '../src/server/catalog/products';

const CLOUD = process.env.CLOUDINARY_CLOUD_NAME ?? '';
const KEY = process.env.CLOUDINARY_API_KEY ?? '';
const SECRET = process.env.CLOUDINARY_API_SECRET ?? '';
const WORK = cloudinaryFolder('bg-work');
const auth = { Authorization: `Basic ${Buffer.from(`${KEY}:${SECRET}`).toString('base64')}` };

// 1600×2000 white card; the garment fits inside 1440×1800 (a 5% margin on every side).
const FINISH = 'e_trim/c_pad,w_1440,h_1800,b_white/c_pad,w_1600,h_2000,b_white/q_90/f_jpg';

function fail(message: string): never {
  throw new Error(message);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const workId = (imageId: string) => `${WORK}/${imageId}`;

async function signedPost(endpoint: string, params: Record<string, string | number>) {
  // Everything is signed except the file itself (Cloudinary's rule).
  const { file, ...signed } = params;
  const body = new URLSearchParams({
    ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    api_key: KEY,
    signature: cloudinarySignature(signed, SECRET),
  });
  void file;
  const res = await fetch(`${cloudinaryApiBase()}/v1_1/${CLOUD}/image/${endpoint}`, { method: 'POST', body });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: { message: string } };
  if (!res.ok) fail(`Cloudinary ${endpoint}: ${json.error?.message ?? res.status}`);
  return json;
}

async function workAsset(imageId: string): Promise<{ status: string | null } | null> {
  const path = workId(imageId).split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${cloudinaryApiBase()}/v1_1/${CLOUD}/resources/image/upload/${path}`, { headers: auth, cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) fail(`Cloudinary lookup failed (${res.status})`);
  const a = (await res.json()) as { info?: { background_removal?: { cloudinary_ai?: { status?: string } } } };
  return { status: a.info?.background_removal?.cloudinary_ai?.status ?? null };
}

/** Turns (clockwise degrees) per image id, so every main photo stands upright: from a JSON file, optional. */
let ROTATE: Record<string, number> = {};

/** Copy of the photo with the background removed (started once, then waited for). Returns the white JPG. */
async function whiteVersion(image: { id: string; url: string }): Promise<Buffer> {
  let asset = await workAsset(image.id);
  if (!asset) {
    await signedPost('upload', {
      file: image.url,
      public_id: workId(image.id),
      background_removal: 'cloudinary_ai',
      timestamp: Math.floor(Date.now() / 1000),
    });
    asset = await workAsset(image.id);
  }
  for (let i = 0; asset?.status === 'pending' && i < 60; i++) {
    await wait(5000);
    asset = await workAsset(image.id);
  }
  if (asset?.status !== 'complete') fail(`Background removal for image ${image.id}: ${asset?.status ?? 'not started'}. Is the add-on enabled?`);
  const angle = ROTATE[image.id] ?? 0;
  const res = await fetch(`https://res.cloudinary.com/${CLOUD}/image/upload/${angle ? `a_${angle}/` : ''}${FINISH}/${workId(image.id)}`);
  if (!res.ok) fail(`Could not render the white version of image ${image.id} (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/** The images to process: every product's photos, covers first (so a review shows the main pictures). */
async function productImages() {
  const images = await db.productImage.findMany({
    where: { product: { status: { not: 'ARCHIVED' } }, url: { contains: 'res.cloudinary.com' }, NOT: { width: 1600, height: 2000 } },
    include: { product: { select: { name: true, slug: true } } },
    orderBy: [{ position: 'asc' }, { product: { name: 'asc' } }],
  });
  return images;
}

async function review(outDir: string, count: number) {
  mkdirSync(outDir, { recursive: true });
  const picks = (await productImages()).slice(0, count);
  for (const img of picks) {
    const white = await whiteVersion(img);
    const before = await fetch(img.url.replace('/image/upload/', '/image/upload/c_limit,w_1600/'));
    writeFileSync(join(outDir, `${img.product.slug}-${img.id}-before.jpg`), Buffer.from(await before.arrayBuffer()));
    writeFileSync(join(outDir, `${img.product.slug}-${img.id}-after.jpg`), white);
    console.log(`  ${img.product.name} (${img.position === 0 ? 'cover' : `photo ${img.position + 1}`}, ${img.id}): done`);
  }
  console.log(`Saved ${picks.length} before/after pairs in ${outDir}. Nothing on the site changed.`);
}

/** Upload one finished JPG into the product's folder the normal (signed, re-checked) way. */
async function uploadWhite(productId: string, imageId: string, jpg: Buffer, actor: Actor) {
  const signed = await requestUpload(productId);
  if (!signed.ok) fail(signed.message);
  const form = new FormData();
  for (const [k, v] of Object.entries(signed.upload.fields)) form.append(k, v);
  form.append('file', new Blob([new Uint8Array(jpg)], { type: 'image/jpeg' }), `${imageId}-white.jpg`);
  const res = await fetch(signed.upload.uploadUrl, { method: 'POST', body: form });
  const body = (await res.json()) as { public_id?: string; version?: number; signature?: string; error?: { message: string } };
  if (!res.ok || !body.public_id) fail(`Upload failed: ${body.error?.message ?? res.status}`);
  const attached = await attachImage(productId, { publicId: body.public_id, version: body.version, signature: body.signature }, actor);
  return attached.ok ? attached.image : fail(attached.message);
}

async function apply(outDir: string, actor: Actor) {
  mkdirSync(outDir, { recursive: true });
  const images = await productImages();
  const byProduct = new Map<string, typeof images>();
  for (const img of images) byProduct.set(img.productId, [...(byProduct.get(img.productId) ?? []), img]);

  for (const [productId, olds] of byProduct) {
    const name = olds[0]!.product.name;
    // 1. White versions of every old photo of this product, uploaded next to the old ones.
    const swaps = new Map<string, string>();
    for (const old of olds) {
      const jpg = await whiteVersion(old);
      writeFileSync(join(outDir, `${old.product.slug}-${old.id}-after.jpg`), jpg);
      swaps.set(old.id, (await uploadWhite(productId, old.id, jpg, actor)).id);
    }
    // 2. Same order, colour and alt text, the white photo in each old photo's place; old photos last.
    const all = await db.productImage.findMany({ where: { productId }, orderBy: { position: 'asc' } });
    const added = new Set(swaps.values());
    const keep = (i: (typeof all)[number], id = i.id) => ({ id, alt: i.alt ?? '', colorId: i.colorId });
    const ordered = all.filter((i) => !added.has(i.id)).map((i) => keep(i, swaps.get(i.id) ?? i.id));
    const oldOnes = all.filter((i) => swaps.has(i.id)).map((i) => keep(i));
    const saved = await saveImages(productId, [...ordered, ...oldOnes], actor);
    if (!saved.ok) fail(`${name}: ${saved.message}`);
    // 3. Remove the old photos (also deletes their Cloudinary files) and the work copies.
    for (const oldId of swaps.keys()) {
      const removed = await deleteImage(productId, oldId, actor);
      if (!removed.ok) fail(`${name}: ${removed.message}`);
      await getCloudinary().destroy(workId(oldId));
    }
    console.log(`  ${name}: ${swaps.size} photo(s) now on white`);
  }
  console.log(images.length ? 'Done.' : 'Nothing to do: every photo is already on white.');
}

async function main() {
  const [mode, outDir, count] = process.argv.slice(2);
  if (!outDir || (mode !== 'review' && mode !== 'apply')) fail('Usage: npm run whiten:photos -- review|apply <outDir> [count|all] [--rotate <file.json>]');
  if (!getCloudinary().configured()) fail('Cloudinary keys are missing from .env.');
  const rotateFile = process.argv[process.argv.indexOf('--rotate') + 1];
  if (process.argv.includes('--rotate') && rotateFile) ROTATE = JSON.parse(readFileSync(rotateFile, 'utf8')) as Record<string, number>;
  if (Object.values(ROTATE).some((a) => ![0, 90, 180, 270].includes(a))) fail('Rotations must be 0, 90, 180 or 270.');
  if (mode === 'review') return review(outDir, count === 'all' || !count || count.startsWith('--') ? (count === 'all' ? Infinity : 4) : Number(count));
  const admin = (await db.user.findFirst({ where: { role: 'ADMIN', deletedAt: null }, orderBy: { createdAt: 'asc' } })) ?? fail('No ADMIN account.');
  return apply(outDir, { id: admin.id, name: `${admin.name ?? 'Admin'} (white backgrounds)`, email: admin.email });
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
