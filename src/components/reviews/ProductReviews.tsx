import Link from 'next/link';
import { FIT_OPTIONS } from '@/lib/reviews/rules';
import type { ReviewSummary } from '@/server/reviews/reviews';
import { ReviewForm } from './ReviewForm';
import s from './reviews.module.css';
import { Stars } from './Stars';

type ReviewRow = { id: string; rating: number; title: string | null; body: string | null; fit: string | null; createdAt: Date; user: { name: string | null } };
type Mine = Parameters<typeof ReviewForm>[0]['mine'];

const day = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
const firstName = (n: string | null) => (n?.trim().split(/\s+/)[0] || 'Customer').slice(0, 30);

/** Ratings summary, fit summary, approved reviews, and the form for verified buyers. */
export function ProductReviews({
  productSlug,
  summary,
  reviews,
  loggedIn,
  canReview,
  mine,
}: {
  productSlug: string;
  summary: ReviewSummary;
  reviews: ReviewRow[];
  loggedIn: boolean;
  canReview: boolean;
  mine: Mine;
}) {
  const max = Math.max(1, ...Object.values(summary.stars));
  return (
    <section className={s.section} aria-labelledby="reviews-title" id="reviews">
      <h2 id="reviews-title" className={s.title}>
        Customer <em>reviews</em>
      </h2>
      <div className={s.layout}>
        <div className={s.summary}>
          {summary.count > 0 ? (
            <>
              <div>
                <div className={s.big}>{summary.average?.toFixed(1)}</div>
                <Stars average={summary.average} count={summary.count} size={18} showCount={false} />
                <div className={s.note} style={{ marginTop: 6 }}>
                  {summary.count} review{summary.count === 1 ? '' : 's'} from verified buyers
                </div>
              </div>
              <ul className={s.bars} aria-label="Ratings breakdown">
                {([5, 4, 3, 2, 1] as const).map((n) => (
                  <li key={n}>
                    <span>{n} ★</span>
                    <span className={s.bar} aria-hidden="true">
                      <span style={{ width: `${(summary.stars[n] / max) * 100}%` }} />
                    </span>
                    <span>{summary.stars[n]}</span>
                  </li>
                ))}
              </ul>
              {summary.fit && (
                <div className={s.fit}>
                  <b>Fit:</b> most say <b>{summary.fit.label.toLowerCase()}</b> ({summary.fit.percent}%)
                  <div className={s.fitScale}>
                    {FIT_OPTIONS.map((f) => (
                      <span key={f.value}>
                        {f.label} · {summary.fit!.counts[f.value]}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className={s.empty}>No reviews yet.</p>
          )}
        </div>

        <div>
          {reviews.length > 0 && (
            <ul className={s.list}>
              {reviews.map((r) => (
                <li key={r.id} className={s.review}>
                  <Stars average={r.rating} count={1} showCount={false} />
                  {r.title && <h3>{r.title}</h3>}
                  {r.body && <p>{r.body}</p>}
                  <div className={s.meta}>
                    {firstName(r.user.name)} · <span className={s.verified}>Verified buyer</span> · {day.format(r.createdAt)}
                    {r.fit ? ` · Fit: ${FIT_OPTIONS.find((f) => f.value === r.fit)?.label.toLowerCase()}` : ''}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {canReview ? (
            <ReviewForm productSlug={productSlug} mine={mine} />
          ) : (
            <p className={s.note} style={{ marginTop: 20 }}>
              {loggedIn ? (
                'You can review this once you’ve received it.'
              ) : (
                <>
                  Bought this? <Link href={`/login?callbackUrl=/product/${productSlug}%23reviews`} style={{ textDecoration: 'underline' }}>Log in</Link> to review it.
                </>
              )}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
