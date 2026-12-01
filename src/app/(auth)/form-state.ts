export type FormState = {
  ok?: boolean;
  message?: string;
  errors?: Partial<Record<string, string>>;
  /** Submitted values (never passwords), to refill the form after an error. */
  values?: Record<string, string>;
};

export const initialFormState: FormState = {};

/** Only allow redirects back into this site, never to another domain. */
export function safeCallbackUrl(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}
