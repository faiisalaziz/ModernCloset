import { ratingLabel } from '@/lib/reviews/rules';
import s from './reviews.module.css';

/** Five stars filled to the average (e.g. 4.3), with the label for screen readers. */
export function Stars({ average, count, size = 14, showCount = true }: { average: number | null; count: number; size?: number; showCount?: boolean }) {
  const pct = average === null ? 0 : (average / 5) * 100;
  return (
    <span className={s.stars} role="img" aria-label={ratingLabel(average, count)} style={{ fontSize: size }}>
      <span className={s.starsTrack} aria-hidden="true">
        ★★★★★
        <span className={s.starsFill} style={{ width: `${pct}%` }}>
          ★★★★★
        </span>
      </span>
      {showCount && count > 0 && (
        <span className={s.starsCount} aria-hidden="true">
          {average?.toFixed(1)} ({count})
        </span>
      )}
    </span>
  );
}
