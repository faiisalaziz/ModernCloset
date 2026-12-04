// Fit answers (shared with the browser; no Zod here).
export const FIT_OPTIONS = [
  { value: 'RUNS_SMALL', label: 'Runs small' },
  { value: 'TRUE_TO_SIZE', label: 'True to size' },
  { value: 'RUNS_LARGE', label: 'Runs large' },
] as const;
export type Fit = (typeof FIT_OPTIONS)[number]['value'];
