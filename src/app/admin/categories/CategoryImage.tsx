/* eslint-disable @next/next/no-img-element -- Cloudinary image */
'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { fileProblem, imageUrl } from '@/lib/catalog/image-rules';
import styles from '../manage.module.css';
import { attachCategoryImageAction, removeCategoryImageAction, requestCategoryUploadAction } from './actions';

const msg = (r: { ok: boolean } & { message?: string }, fallback: string) => (r.ok ? null : (r.message ?? fallback));

/** One image per category: signed upload to Cloudinary, checked again on the server. */
export function CategoryImage({ categoryId, url, uploadsEnabled }: { categoryId: string; url: string | null; uploadsEnabled: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    const pre = fileProblem(file);
    if (pre) return toast.show(pre, 'error');
    setBusy(true);
    try {
      const signed = await requestCategoryUploadAction(categoryId);
      if (!signed.ok || !('upload' in signed)) return toast.show(msg(signed, 'Could not start the upload.')!, 'error');
      const body = new FormData();
      for (const [k, v] of Object.entries(signed.upload.fields)) body.append(k, v);
      body.append('file', file);
      const res = await fetch(signed.upload.uploadUrl, { method: 'POST', body });
      const json = (await res.json().catch(() => ({}))) as { public_id?: string; version?: number; signature?: string; error?: { message?: string } };
      if (!res.ok || !json.public_id) return toast.show(json.error?.message ?? 'Cloudinary rejected the file.', 'error');
      const r = await attachCategoryImageAction(categoryId, { publicId: json.public_id, version: json.version ?? '', signature: json.signature ?? '' });
      const err = msg(r, 'Could not save the image.');
      if (err) return toast.show(err, 'error');
      toast.show('Image saved.');
      router.refresh();
    } catch {
      toast.show('Network error while uploading.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    const r = await removeCategoryImageAction(categoryId);
    setBusy(false);
    const err = msg(r, 'Could not remove the image.');
    if (err) return toast.show(err, 'error');
    toast.show('Image removed.');
    router.refresh();
  }

  return (
    <section className={styles.panel} aria-labelledby="cat-image">
      <h2 id="cat-image">Image</h2>
      <p className={styles.hint}>Shown on category tiles. JPG, PNG or WebP, up to 5 MB.</p>
      <div className={styles.row}>
        {url ? <img className={styles.catImage} src={imageUrl(url, 'w_320,h_320,c_fill')} alt="Category image" /> : <span className={styles.catImage} />}
        {uploadsEnabled ? (
          <div className={styles.stack} style={{ gap: 10 }}>
            <label className="btn btn--solid" style={{ cursor: busy ? 'progress' : 'pointer' }}>
              {busy ? 'Working…' : url ? 'Replace image' : 'Upload image'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="visually-hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
            </label>
            {url && (
              <Button type="button" variant="secondary" onClick={remove} disabled={busy}>
                Remove image
              </Button>
            )}
          </div>
        ) : (
          <p className={styles.alert}>Image uploads need the Cloudinary keys in .env.</p>
        )}
      </div>
    </section>
  );
}
