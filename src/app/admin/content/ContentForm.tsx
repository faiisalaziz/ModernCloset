'use client';

/* eslint-disable @next/next/no-img-element -- small previews */
import { useActionState, useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button, CheckboxField, SelectField, TextField, TextareaField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { fileProblem } from '@/lib/catalog/image-rules';
import { deleteContentAction, requestContentUploadAction, saveContentAction, verifyContentUploadAction, type ContentState } from './actions';
import styles from '../coupons/coupons.module.css';

export type ContentValues = Record<string, string | boolean>;
type Kind = 'announcement' | 'hero' | 'collection';

export function ContentForm({ kind, id, values, photos }: { kind: Kind; id?: string; values: ContentValues; photos?: { url: string; label: string }[] }) {
  const toast = useToast();
  const [state, action, pending] = useActionState<ContentState, FormData>(saveContentAction, {});
  const [image, setImage] = useState({ url: String(values.imageUrl ?? ''), publicId: String(values.imagePublicId ?? '') });
  const [usePuffer, setUsePuffer] = useState(Boolean(values.usePuffer));
  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    if (state.at && state.message) toast.show(state.message, state.ok ? 'success' : 'error');
  }, [state, toast]);
  const e = state.ok === false ? (state.errors ?? {}) : {};
  const v = (k: string) => String(values[k] ?? '');

  async function upload(file: File | undefined) {
    if (!file) return;
    const pre = fileProblem(file);
    if (pre) return toast.show(pre, 'error');
    setUploading(true);
    try {
      const signed = await requestContentUploadAction();
      if (!('upload' in signed) || !signed.ok) return toast.show(signed.message, 'error');
      const body = new FormData();
      for (const [k, val] of Object.entries(signed.upload.fields)) body.append(k, val);
      body.append('file', file);
      const res = await fetch(signed.upload.uploadUrl, { method: 'POST', body });
      const json = (await res.json().catch(() => ({}))) as { public_id?: string; version?: number; signature?: string; error?: { message?: string } };
      if (!res.ok || !json.public_id) return toast.show(json.error?.message ?? 'Upload failed.', 'error');
      const ok = await verifyContentUploadAction({ publicId: json.public_id, version: json.version ?? '', signature: json.signature ?? '' });
      if (!('url' in ok) || !ok.ok) return toast.show(ok.message, 'error');
      setImage({ url: ok.url, publicId: ok.publicId });
      setUsePuffer(false);
    } finally {
      setUploading(false);
    }
  }

  return (
    <form action={action} className={styles.form} style={{ maxWidth: 'none', gap: 12 }} key={state.ok ? state.at : 'edit'}>
      <input type="hidden" name="kind" value={kind} />
      {id && <input type="hidden" name="id" value={id} />}
      {kind === 'announcement' && (
        <div className={styles.grid}>
          <TextField name="text" label="Text" required maxLength={160} defaultValue={v('text')} error={e.text} hint="{freeShippingFrom} becomes your free-shipping amount, e.g. ₹1,499." />
          <TextField name="linkUrl" label="Link (optional)" placeholder="/shop" defaultValue={v('linkUrl')} error={e.linkUrl} />
        </div>
      )}
      {kind === 'hero' && (
        <div className={styles.grid}>
          <TextField name="eyebrow" label="Small line above" maxLength={60} defaultValue={v('eyebrow')} error={e.eyebrow} placeholder="Clothing store · Since 2026" />
          <TextField name="heading1" label="Heading, line 1" required maxLength={40} defaultValue={v('heading1')} error={e.heading1} placeholder="Modern" />
          <TextField name="heading2" label="Heading, line 2" maxLength={40} defaultValue={v('heading2')} error={e.heading2} placeholder="Closet." />
          <TextField name="ctaLabel" label="Button label" required maxLength={40} defaultValue={v('ctaLabel')} error={e.ctaLabel} placeholder="Explore the collection" />
          <TextField name="ctaUrl" label="Button link" required defaultValue={v('ctaUrl')} error={e.ctaUrl} placeholder="/shop" />
        </div>
      )}
      {kind === 'hero' && <TextareaField name="lede" label="Intro text" rows={2} maxLength={240} defaultValue={v('lede')} error={e.lede} />}
      {kind === 'collection' && (
        <>
          <div className={styles.grid}>
            <TextField name="title" label="Title" required maxLength={40} defaultValue={v('title')} error={e.title} placeholder="Outerwear" />
            <TextField name="linkUrl" label="Link" required defaultValue={v('linkUrl')} error={e.linkUrl} placeholder="/shop/jackets" />
            <SelectField
              name="tone"
              label="Tile colour"
              defaultValue={v('tone') || 'SAND'}
              options={[
                { value: 'SAND', label: 'Sand' },
                { value: 'ACCENT', label: 'Accent (follows the site colour)' },
                { value: 'INK', label: 'Ink' },
                { value: 'STONE', label: 'Stone' },
              ]}
            />
            <TextField name="imageAlt" label="Photo description" maxLength={120} defaultValue={v('imageAlt')} error={e.imageAlt} />
          </div>
          <CheckboxField name="usePuffer" label="Show the animated puffer instead of a photo" checked={usePuffer} onChange={(ev) => setUsePuffer(ev.target.checked)} />
          <input type="hidden" name="imageUrl" value={usePuffer ? '' : image.url} />
          <input type="hidden" name="imagePublicId" value={usePuffer ? '' : image.publicId} />
          {!usePuffer && (
            <div className={styles.pick} style={{ maxHeight: 'none' }}>
              <legend>Photo</legend>
              {photos?.map((p) => (
                <button key={p.url} type="button" onClick={() => setImage({ url: p.url, publicId: '' })} title={p.label} style={{ padding: 0, border: image.url === p.url ? '2px solid var(--ink)' : '2px solid transparent', borderRadius: 8, background: 'none', cursor: 'pointer' }}>
                  <img src={p.url} alt={p.label} width={64} height={80} style={{ objectFit: 'cover', borderRadius: 6, display: 'block' }} />
                </button>
              ))}
              {image.url && !photos?.some((p) => p.url === image.url) && <img src={image.url} alt="Uploaded" width={64} height={80} style={{ objectFit: 'cover', borderRadius: 6, outline: '2px solid var(--ink)' }} />}
              <label style={{ flexBasis: '100%', fontSize: 13 }}>
                Or upload (JPG, PNG or WebP, up to 5 MB):{' '}
                <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={(ev) => void upload(ev.target.files?.[0])} />
              </label>
              {e.imageUrl && <p className={styles.err}>{e.imageUrl}</p>}
            </div>
          )}
        </>
      )}
      <div className={styles.grid}>
        <TextField name="startsAt" label="Starts (India time)" type="datetime-local" defaultValue={v('startsAt')} error={e.startsAt} hint="Empty = now." />
        <TextField name="endsAt" label="Ends (India time)" type="datetime-local" defaultValue={v('endsAt')} error={e.endsAt} hint="Empty = never." />
        <TextField name="sortOrder" label="Order" inputMode="numeric" defaultValue={v('sortOrder') || '0'} hint="Lower shows first." />
      </div>
      <CheckboxField name="isActive" label="Active" defaultChecked={values.isActive !== false} />
      <div className={styles.actions}>
        <Button type="submit" disabled={pending || uploading}>
          {pending ? 'Saving…' : id ? 'Save' : 'Add'}
        </Button>
        {id && (
          <ConfirmDialog
            title="Delete this?"
            description="It disappears from the homepage at once."
            confirmLabel="Delete"
            tone="danger"
            onConfirm={async () => {
              const r = await deleteContentAction(kind, id);
              if (!r.ok) throw new Error(r.message);
              toast.show(r.message);
            }}
            trigger={(open) => (
              <Button type="button" variant="danger" onClick={open}>
                Delete
              </Button>
            )}
          />
        )}
      </div>
    </form>
  );
}
