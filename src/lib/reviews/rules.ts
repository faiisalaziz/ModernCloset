// Review form rules and the numbers shown on the shop (pure: used by the browser and the server).
import { z } from 'zod';

export const FIT_OPTIONS = [
  { value: 'RUNS_SMALL', label: 'Runs small' },
  { value: 'TRUE_TO_SIZE', label: 'True to size' },
  { value: 'RUNS_LARGE', label: 'Runs large' },
] as const;
export type Fit = (typeof FIT_OPTIONS)[number]['value'];

const optional = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, { error: `Keep the ${label} under ${max} characters.` })
    .optional()
    .transform((v) => v || null);

export const reviewSchema = z.strictObject({
  productSlug: z.string().trim().min(1).max(120),
  rating: z.coerce.number({ error: 'Choose a rating from 1 to 5 stars.' }).int().min(1, { error: 'Choose a rating from 1 to 5 stars.' }).max(5, { error: 'Choose a rating from 1 to 5 stars.' }),
  title: optional(120, 'title'),
  body: optional(3000, 'review'),
  fit: z.enum(['RUNS_SMALL', 'TRUE_TO_SIZE', 'RUNS_LARGE']).optional().nullable().transform((v) => v ?? null),
});
export type ReviewInput = z.input<typeof reviewSchema>;

/** Average to one decimal, e.g. 4.3 (null with no reviews). */
export function averageRating(sum: number, count: number): number | null {
  return count > 0 ? Math.round((sum / count) * 10) / 10 : null;
}

/** "Most say: True to size (72%)", or null when fewer than 3 people said anything about fit. */
export function fitSummary(counts: Record<Fit, number>): { label: string; percent: number; counts: Record<Fit, number> } | null {
  const total = counts.RUNS_SMALL + counts.TRUE_TO_SIZE + counts.RUNS_LARGE;
  if (total < 3) return null;
  const top = FIT_OPTIONS.reduce((best, o) => (counts[o.value] > counts[best.value] ? o : best), FIT_OPTIONS[1]);
  return { label: top.label, percent: Math.round((counts[top.value] / total) * 100), counts };
}

/** Stars as text for screen readers and alt text: "4.3 out of 5 stars (12 reviews)". */
export function ratingLabel(avg: number | null, count: number): string {
  return avg === null ? 'No reviews yet' : `${avg} out of 5 stars (${count} review${count === 1 ? '' : 's'})`;
}
