export type FormState = {
  ok?: boolean;
  message?: string;
  errors?: Partial<Record<string, string>>;
  /** Submitted values (never passwords), to refill the form after an error. */
  values?: Record<string, string>;
};

export const initialFormState: FormState = {};

/**
 * Only allow redirects back into this site, never to another domain. Browsers ignore tabs and newlines in
 * URLs and treat "\" like "/", so "/\t/evil.example" or "/\evil.example" would mean "//evil.example": any
 * backslash or control character is refused too. Resolving against a dummy origin is the final check.
 */
export function safeCallbackUrl(value: string | null | undefined): string {
  if (!value || value.length > 500 || !value.startsWith('/') || value.startsWith('//')) return '/';
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return '/';
  try {
    const u = new URL(value, 'http://same.invalid');
    if (u.origin !== 'http://same.invalid') return '/';
    return u.pathname + u.search + u.hash;
  } catch {
    return '/';
  }
}
