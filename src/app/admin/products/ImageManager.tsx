/* eslint-disable @next/next/no-img-element -- Cloudinary already resizes and optimises these */
'use client';

import { useRouter } from 'next/navigation';
import { useState, type DragEvent } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { fileProblem, imageUrl } from '@/lib/catalog/image-rules';
import { attachImageAction, deleteImageAction, requestUploadAction, saveImagesAction } from './actions';
import styles from './products.module.css';

export type ImageItem = { id: string; url: string; alt: string; colorId: string | null };
type Upload = { name: string; status: 'uploading' | 'done' | 'error'; message?: string };

const errorOf = (r: { ok: boolean } & { message?: string }) => (r.ok ? null : (r.message ?? 'Something went wrong.'));

export function ImageManager({
  productId,
  initial,
  colors,
  uploadsEnabled,
}: {
  productId: string;
  initial: ImageItem[];
  colors: { id: string; name: string }[];
  uploadsEnabled: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const [images, setImages] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [dropOver, setDropOver] = useState(false);

  const change = (next: ImageItem[]) => {
    setImages(next);
    setDirty(true);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= images.length || from === to) return;
    const next = [...images];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    change(next);
  };
  const patch = (i: number, p: Partial<ImageItem>) => change(images.map((img, j) => (j === i ? { ...img, ...p } : img)));

  async function uploadOne(file: File) {
    const setStatus = (u: Partial<Upload>) => setUploads((list) => list.map((x) => (x.name === file.name ? { ...x, ...u } : x)));
    const pre = fileProblem(file);
    if (pre) return setStatus({ status: 'error', message: pre });

    const signed = await requestUploadAction(productId);
    if (!signed.ok || !('upload' in signed)) return setStatus({ status: 'error', message: errorOf(signed) ?? 'Could not start the upload.' });

    const body = new FormData();
    for (const [k, v] of Object.entries(signed.upload.fields)) body.append(k, v);
    body.append('file', file);
    let res: Response;
    try {
      res = await fetch(signed.upload.uploadUrl, { method: 'POST', body });
    } catch {
      return setStatus({ status: 'error', message: 'Network error while uploading.' });
    }
    const json = (await res.json().catch(() => ({}))) as { public_id?: string; version?: number; signature?: string; error?: { message?: string } };
    if (!res.ok || !json.public_id) return setStatus({ status: 'error', message: json.error?.message ?? 'Cloudinary rejected the file.' });

    const attached = await attachImageAction(productId, { publicId: json.public_id, version: json.version ?? '', signature: json.signature ?? '' });
    if (!attached.ok || !('image' in attached)) return setStatus({ status: 'error', message: errorOf(attached) ?? 'Could not save the image.' });
    setImages((list) => [...list, { id: attached.image.id, url: attached.image.url, alt: attached.image.alt ?? '', colorId: attached.image.colorId }]);
    setStatus({ status: 'done' });
  }

  async function handleFiles(files: FileList | File[]) {
    const list = [...files].slice(0, 20);
    if (!list.length) return;
    setUploads(list.map((f) => ({ name: f.name, status: 'uploading' })));
    for (const f of list) await uploadOne(f); // one at a time keeps the order predictable
    router.refresh();
  }

  async function save() {
    setSaving(true);
    const result = await saveImagesAction(
      productId,
      images.map(({ id, alt, colorId }) => ({ id, alt, colorId })),
    );
    setSaving(false);
    const err = errorOf(result);
    if (err) return toast.show(err, 'error');
    setDirty(false);
    toast.show('Images saved.');
    router.refresh();
  }

  async function remove(id: string) {
    const result = await deleteImageAction(productId, id);
    const err = errorOf(result);
    if (err) throw new Error(err);
    setImages((list) => list.filter((i) => i.id !== id));
    toast.show('notice' in result && result.notice ? result.notice : 'Image deleted.', 'notice' in result && result.notice ? 'error' : 'success');
    router.refresh();
  }

  const onDragStart = (i: number) => (e: DragEvent) => {
    setDragIndex(i);
    e.dataTransfer.effectAllowed = 'move';
  };
  const onDragOver = (i: number) => (e: DragEvent) => {
    if (dragIndex === null) return;
    e.preventDefault();
    setOverIndex(i);
  };
  const onDrop = (i: number) => (e: DragEvent) => {
    e.preventDefault();
    if (dragIndex !== null) move(dragIndex, i);
    setDragIndex(null);
    setOverIndex(null);
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {uploadsEnabled ? (
        <label
          className={styles.dropzone}
          data-over={dropOver || undefined}
          onDragOver={(e) => {
            if (dragIndex !== null) return;
            e.preventDefault();
            setDropOver(true);
          }}
          onDragLeave={() => setDropOver(false)}
          onDrop={(e) => {
            if (dragIndex !== null) return;
            e.preventDefault();
            setDropOver(false);
            void handleFiles(e.dataTransfer.files);
          }}
        >
          <b>Drop images here or click to choose</b>
          <span>JPG, PNG or WebP · up to 5 MB each</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="visually-hidden" onChange={(e) => e.target.files && void handleFiles(e.target.files)} />
        </label>
      ) : (
        <p className={styles.alert}>Image uploads aren’t set up yet. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET to .env and restart the server.</p>
      )}

      {uploads.length > 0 && (
        <ul className={styles.uploads} aria-live="polite">
          {uploads.map((u) => (
            <li key={u.name} className={u.status === 'error' ? styles.uploadError : undefined}>
              {u.status === 'uploading' ? '⏳' : u.status === 'done' ? '✓' : '✗'} {u.name}
              {u.message ? `: ${u.message}` : ''}
            </li>
          ))}
        </ul>
      )}

      {images.length > 0 && (
        <div className={styles.imageGrid}>
          {images.map((img, i) => (
            <div
              key={img.id}
              className={styles.imageCard}
              data-dragging={dragIndex === i || undefined}
              data-drop-target={overIndex === i && dragIndex !== i ? true : undefined}
              onDragOver={onDragOver(i)}
              onDrop={onDrop(i)}
            >
              <div className={styles.imageFrame} draggable onDragStart={onDragStart(i)} onDragEnd={() => setDragIndex(null)} title="Drag to reorder">
                <img src={imageUrl(img.url, 'w_400,h_500,c_fill')} alt={img.alt || `Product image ${i + 1}`} loading="lazy" />
                {i === 0 && <span className={styles.coverBadge}>Cover</span>}
              </div>
              <input value={img.alt} placeholder="Alt text (describe the photo)" aria-label={`Alt text for image ${i + 1}`} maxLength={200} onChange={(e) => patch(i, { alt: e.target.value })} />
              <select value={img.colorId ?? ''} aria-label={`Colour for image ${i + 1}`} onChange={(e) => patch(i, { colorId: e.target.value || null })}>
                <option value="">All colours</option>
                {colors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className={styles.imageTools}>
                <span>
                  <button type="button" className={styles.iconButton} onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move image ${i + 1} earlier`}>
                    ←
                  </button>
                  <button type="button" className={styles.iconButton} onClick={() => move(i, i + 1)} disabled={i === images.length - 1} aria-label={`Move image ${i + 1} later`}>
                    →
                  </button>
                </span>
                {i !== 0 && (
                  <Button type="button" variant="secondary" style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }} onClick={() => move(i, 0)}>
                    Make cover
                  </Button>
                )}
                <ConfirmDialog
                  title="Delete this image?"
                  description="It’s removed from the product and from Cloudinary (unless a copied product still uses it). This can’t be undone."
                  confirmLabel="Delete"
                  tone="danger"
                  onConfirm={() => remove(img.id)}
                  trigger={(open) => (
                    <button type="button" className={styles.iconButton} onClick={open} aria-label={`Delete image ${i + 1}`}>
                      🗑
                    </button>
                  )}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {images.length > 0 && (
        <div className={styles.inline}>
          <Button type="button" onClick={save} disabled={!dirty || saving}>
            {saving ? 'Saving…' : 'Save order, alt text and colours'}
          </Button>
          {dirty && <span className={styles.sub}>Unsaved image changes</span>}
        </div>
      )}
    </div>
  );
}
