'use client';

/* eslint-disable @next/next/no-img-element -- small thumbnails */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createReturnAction, requestReturnUploadAction } from '@/app/(shop)/order/[orderNumber]/return/actions';
import { fileProblem } from '@/lib/catalog/image-rules';
import { formatINR } from '@/lib/money';
import type { ReturnOptions } from '@/server/returns/returns';
import styles from '@/components/account/account.module.css';
import r from './returns.module.css';

type Options = NonNullable<ReturnOptions>;
type Photo = { name: string; status: 'uploading' | 'done' | 'error'; message?: string; data?: { publicId: string; version: string | number; signature: string } };

export function ReturnForm({ options, token, backHref }: { options: Options; token: string | null; backHref: string }) {
  const router = useRouter();
  const [type, setType] = useState<'REFUND' | 'EXCHANGE'>('REFUND');
  const [picked, setPicked] = useState<Record<string, { qty: number; size: string }>>({});
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const selectable = options.items.filter((i) => i.remaining > 0 && !i.finalSale);
  const chosen = selectable.filter((i) => picked[i.orderItemId]);
  const exchangeable = chosen.length > 0 && chosen.every((i) => i.exchangeSizes.length > 0);
  const estimate = chosen.reduce((s, i) => s + i.unitValue * (picked[i.orderItemId]?.qty ?? 1), 0);

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    for (const file of [...files].slice(0, 3 - photos.length)) {
      const pre = fileProblem(file);
      if (pre) {
        setPhotos((p) => [...p, { name: file.name, status: 'error', message: pre }]);
        continue;
      }
      setPhotos((p) => [...p, { name: file.name, status: 'uploading' }]);
      const set = (u: Partial<Photo>) => setPhotos((p) => p.map((x) => (x.name === file.name ? { ...x, ...u } : x)));
      const signed = await requestReturnUploadAction(options.orderNumber, token);
      if (!signed.ok) {
        set({ status: 'error', message: signed.message });
        continue;
      }
      const body = new FormData();
      for (const [k, v] of Object.entries(signed.upload.fields)) body.append(k, v);
      body.append('file', file);
      try {
        const res = await fetch(signed.upload.uploadUrl, { method: 'POST', body });
        const json = (await res.json().catch(() => ({}))) as { public_id?: string; version?: number; signature?: string; error?: { message?: string } };
        if (!res.ok || !json.public_id) set({ status: 'error', message: json.error?.message ?? 'The photo couldn’t be uploaded.' });
        else set({ status: 'done', data: { publicId: json.public_id, version: json.version ?? '', signature: json.signature ?? '' } });
      } catch {
        set({ status: 'error', message: 'Network error while uploading.' });
      }
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!chosen.length) return setError('Choose at least one item.');
    if (!reason) return setError('Choose a reason.');
    if (type === 'EXCHANGE' && chosen.some((i) => !picked[i.orderItemId]?.size)) return setError('Choose the new size for each item.');
    if (photos.some((p) => p.status === 'uploading')) return setError('Please wait for the photos to finish uploading.');
    setSending(true);
    const res = await createReturnAction(token, {
      orderNumber: options.orderNumber,
      type,
      reason,
      ...(note.trim() ? { note: note.trim() } : {}),
      items: chosen.map((i) => ({
        orderItemId: i.orderItemId,
        quantity: picked[i.orderItemId]!.qty,
        ...(type === 'EXCHANGE' ? { exchangeVariantId: picked[i.orderItemId]!.size } : {}),
      })),
      photos: photos.filter((p) => p.status === 'done' && p.data).map((p) => p.data!),
    });
    setSending(false);
    if (res.ok) {
      setDone(res.number);
      router.refresh();
    } else setError(res.message);
  }

  if (done) {
    return (
      <section className={styles.section} role="status">
        <h2 style={{ marginTop: 0 }}>Request {done} sent</h2>
        <p>We’ve emailed you a copy. We usually review requests within a working day and will email you the next steps.</p>
        <Link href={backHref} className="btn btn--solid">
          Back to your order
        </Link>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className={styles.form}>
      <section className={styles.section} aria-labelledby="r-items">
        <h2 id="r-items" style={{ marginTop: 0 }}>
          1. Which items?
        </h2>
        <ul className={r.items}>
          {options.items.map((i) => {
            const on = !!picked[i.orderItemId];
            const disabled = i.remaining === 0 || i.finalSale;
            return (
              <li key={i.orderItemId} className={`${r.item} ${disabled ? r.disabled : ''}`}>
                <label className={r.pick}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={disabled}
                    onChange={(e) =>
                      setPicked((p) => {
                        const next = { ...p };
                        if (e.target.checked) next[i.orderItemId] = { qty: 1, size: '' };
                        else delete next[i.orderItemId];
                        return next;
                      })
                    }
                  />
                  {i.image ? <img src={i.image} alt="" width={52} height={65} /> : <span className={r.thumb} />}
                  <span>
                    <b>{i.name}</b>
                    <small>
                      {i.color} · {i.size} · bought {i.quantity}
                    </small>
                    {i.finalSale && <small className={r.tag}>Final sale: can’t be returned</small>}
                    {!i.finalSale && i.remaining === 0 && <small className={r.tag}>Already in a return request</small>}
                  </span>
                </label>
                {on && (
                  <div className={r.options}>
                    {i.remaining > 1 && (
                      <label>
                        Quantity{' '}
                        <select className={styles.input} value={picked[i.orderItemId]!.qty} onChange={(e) => setPicked((p) => ({ ...p, [i.orderItemId]: { ...p[i.orderItemId]!, qty: Number(e.target.value) } }))}>
                          {Array.from({ length: i.remaining }, (_, n) => n + 1).map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {type === 'EXCHANGE' && (
                      <label>
                        New size{' '}
                        <select className={styles.input} value={picked[i.orderItemId]!.size} onChange={(e) => setPicked((p) => ({ ...p, [i.orderItemId]: { ...p[i.orderItemId]!, size: e.target.value } }))} required>
                          <option value="">Choose…</option>
                          {i.exchangeSizes.map((s) => (
                            <option key={s.variantId} value={s.variantId}>
                              {s.size}
                              {s.available <= 3 ? ` (only ${s.available} left)` : ''}
                            </option>
                          ))}
                        </select>
                        {i.exchangeSizes.length === 0 && <small className={r.tag}> No other sizes in stock right now</small>}
                      </label>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="r-how">
        <h2 id="r-how" style={{ marginTop: 0 }}>
          2. Refund or a different size?
        </h2>
        <div className={r.choice}>
          <label>
            <input type="radio" name="type" checked={type === 'REFUND'} onChange={() => setType('REFUND')} /> Refund to my original payment method
            {chosen.length > 0 && <small> (about {formatINR(estimate)})</small>}
          </label>
          <label className={!exchangeable && chosen.length > 0 ? r.disabled : undefined}>
            <input type="radio" name="type" checked={type === 'EXCHANGE'} disabled={chosen.length > 0 && !exchangeable} onChange={() => setType('EXCHANGE')} /> Exchange for a different size (same colour, free)
          </label>
        </div>
        <div className={styles.field} style={{ marginTop: 12 }}>
          <label htmlFor="r-reason">Reason</label>
          <select id="r-reason" className={styles.input} value={reason} onChange={(e) => setReason(e.target.value)} required>
            <option value="">Choose…</option>
            {options.reasons.map((x) => (
              <option key={x.code} value={x.code}>
                {x.label}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor="r-note">Anything else? (optional)</label>
          <textarea id="r-note" className={styles.input} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {options.photosEnabled && (
          <div className={styles.field}>
            <label htmlFor="r-photos">Photos (optional, up to 3; JPG, PNG or WebP up to 5 MB)</label>
            <input id="r-photos" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={photos.length >= 3} onChange={(e) => void addPhotos(e.target.files)} />
            {photos.map((p) => (
              <small key={p.name} className={p.status === 'error' ? styles.err : styles.hint}>
                {p.name}: {p.status === 'uploading' ? 'uploading…' : p.status === 'done' ? 'added' : p.message}
              </small>
            ))}
          </div>
        )}
      </section>

      {error && (
        <p className={styles.err} role="alert">
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <button type="submit" className="btn btn--solid" disabled={sending || !chosen.length}>
          {sending ? 'Sending…' : 'Send request'}
        </button>
        <Link href={backHref} className="btn">
          Cancel
        </Link>
      </div>
    </form>
  );
}
