'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { imageProblem } from '@/lib/catalog/image-rules';
import { guardAction, isDenied } from '@/server/admin/guard';
import { cloudinaryFolder, getCloudinary } from '@/server/cloudinary';
import { deleteContent, saveContent, type ContentKind } from '@/server/content/content';

export type ContentState = { ok?: boolean; message?: string; errors?: Record<string, string>; at?: number };

const kindSchema = z.enum(['announcement', 'hero', 'collection']);
const idSchema = z.string().trim().min(1).max(40);
const folder = () => cloudinaryFolder('content');

function read(kind: ContentKind, fd: FormData) {
  const get = (k: string) => (typeof fd.get(k) === 'string' ? (fd.get(k) as string) : '');
  const common = { isActive: fd.get('isActive') === 'on', sortOrder: get('sortOrder'), startsAt: get('startsAt'), endsAt: get('endsAt') };
  if (kind === 'announcement') return { text: get('text'), linkUrl: get('linkUrl'), ...common };
  if (kind === 'hero') return { eyebrow: get('eyebrow'), heading1: get('heading1'), heading2: get('heading2'), lede: get('lede'), ctaLabel: get('ctaLabel'), ctaUrl: get('ctaUrl'), ...common };
  return { title: get('title'), linkUrl: get('linkUrl'), imageUrl: get('imageUrl'), imagePublicId: get('imagePublicId'), imageAlt: get('imageAlt'), usePuffer: fd.get('usePuffer') === 'on', tone: get('tone'), ...common };
}

export async function saveContentAction(_prev: ContentState, fd: FormData): Promise<ContentState> {
  const user = await guardAction('content.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const kind = kindSchema.safeParse(fd.get('kind'));
  if (!kind.success) return { ok: false, message: 'Invalid request.', at: Date.now() };
  const rawId = fd.get('id');
  const id = rawId ? idSchema.safeParse(rawId) : null;
  if (id && !id.success) return { ok: false, message: 'Invalid request.', at: Date.now() };
  const r = await saveContent(user, kind.data, id?.data ?? null, read(kind.data, fd));
  if (r.ok) revalidatePath('/admin/content');
  return { ok: r.ok, message: r.message, errors: r.ok ? undefined : r.errors, at: Date.now() };
}

export async function deleteContentAction(kindRaw: string, idRaw: string): Promise<{ ok: boolean; message: string }> {
  const user = await guardAction('content.manage');
  if (isDenied(user)) return user;
  const kind = kindSchema.safeParse(kindRaw);
  const id = idSchema.safeParse(idRaw);
  if (!kind.success || !id.success) return { ok: false, message: 'Invalid request.' };
  const r = await deleteContent(user, kind.data, id.data);
  if (r.ok) revalidatePath('/admin/content');
  return r;
}

/** Permission to upload one tile photo straight to Cloudinary. */
export async function requestContentUploadAction() {
  const user = await guardAction('content.manage');
  if (isDenied(user)) return user;
  const c = getCloudinary();
  if (!c.configured()) return { ok: false as const, message: 'Uploads need Cloudinary (see README). You can pick a built-in photo instead.' };
  return { ok: true as const, upload: c.signUpload(folder()) };
}

/** Checks an upload with Cloudinary (signature, folder, JPG/PNG/WebP, ≤ 5 MB) before the form may use it. */
export async function verifyContentUploadAction(raw: { publicId: string; version: string | number; signature: string }) {
  const user = await guardAction('content.manage');
  if (isDenied(user)) return user;
  const p = z.strictObject({ publicId: z.string().min(1).max(300), version: z.union([z.string(), z.number()]), signature: z.string().min(1).max(100) }).safeParse(raw);
  if (!p.success) return { ok: false as const, message: 'Upload details are missing.' };
  const c = getCloudinary();
  if (!c.verifyUploadSignature(p.data.publicId, p.data.version, p.data.signature) || !p.data.publicId.startsWith(`${folder()}/`)) return { ok: false as const, message: 'That upload could not be verified.' };
  const asset = await c.getAsset(p.data.publicId);
  const problem = asset ? imageProblem(asset) : 'The uploaded image could not be found.';
  if (problem || !asset) {
    if (asset) await c.destroy(p.data.publicId).catch(() => {});
    return { ok: false as const, message: problem ?? 'Invalid image.' };
  }
  return { ok: true as const, url: asset.secureUrl, publicId: p.data.publicId };
}
