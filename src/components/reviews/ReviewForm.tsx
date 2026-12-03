'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { submitReviewAction } from '@/app/(shop)/product/[slug]/review-actions';
import { FIT_OPTIONS, type Fit } from '@/lib/reviews/rules';
import s from './reviews.module.css';

type Mine = { rating: number; title: string | null; body: string | null; fit: Fit | null; status: 'PENDING' | 'APPROVED' | 'HIDDEN' } | null;

/** Write or edit your review (shown only to customers who received the product). */
export function ReviewForm({ productSlug, mine }: { productSlug: string; mine: Mine }) {
  const router = useRouter();
  const [rating, setRating] = useState(mine?.rating ?? 0);
  const [title, setTitle] = useState(mine?.title ?? '');
  const [body, setBody] = useState(mine?.body ?? '');
  const [fit, setFit] = useState<Fit | ''>(mine?.fit ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState(!mine);

  if (!open) {
    return (
      <div className={s.form}>
        <p className={s.note}>
          {mine?.status === 'PENDING' ? 'Your review is waiting to be checked.' : mine?.status === 'HIDDEN' ? 'Your review isn’t shown on the site.' : 'Thanks for your review.'}{' '}
          <button type="button" className="btn" style={{ minHeight: 36, padding: '0 16px', fontSize: 14 }} onClick={() => setOpen(true)}>
            Edit your review
          </button>
        </p>
      </div>
    );
  }

  return (
    <form
      className={s.form}
      id="write-review"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!rating) return setMsg({ ok: false, text: 'Choose a rating from 1 to 5 stars.' });
        setSending(true);
        setMsg(null);
        const r = await submitReviewAction({ productSlug, rating, title, body, fit: fit || null });
        setSending(false);
        setMsg({ ok: r.ok, text: r.message });
        if (r.ok) {
          setOpen(false);
          router.refresh();
        }
      }}
    >
      <h3>{mine ? 'Edit your review' : 'Write a review'}</h3>
      <fieldset className={s.starPick}>
        <legend>Your rating</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={n <= rating ? s.on : undefined} title={`${n} star${n === 1 ? '' : 's'}`}>
            <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} aria-label={`${n} star${n === 1 ? '' : 's'}`} />
            <span aria-hidden="true">★</span>
          </label>
        ))}
      </fieldset>
      <div className={s.field}>
        <label htmlFor="rv-title">Title (optional)</label>
        <input id="rv-title" className={s.input} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className={s.field}>
        <label htmlFor="rv-body">Your review (optional)</label>
        <textarea id="rv-body" className={s.input} rows={4} maxLength={3000} value={body} onChange={(e) => setBody(e.target.value)} />
      </div>
      <div className={s.field}>
        <span style={{ fontWeight: 600 }}>How does it fit? (optional)</span>
        <div className={s.chips} role="radiogroup" aria-label="Fit">
          {FIT_OPTIONS.map((f) => (
            <label key={f.value}>
              <input type="radio" name="fit" value={f.value} checked={fit === f.value} onChange={() => setFit(f.value)} />
              {f.label}
            </label>
          ))}
        </div>
      </div>
      <p className={s.note}>Reviews are checked before they appear. Only your first name is shown.</p>
      {msg && (
        <p className={msg.ok ? s.ok : s.err} role="status">
          {msg.text}
        </p>
      )}
      <div>
        <button type="submit" className="btn btn--solid" disabled={sending}>
          {sending ? 'Sending…' : 'Submit review'}
        </button>
      </div>
    </form>
  );
}
