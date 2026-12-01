import { z } from 'zod';
import { isCommonPassword } from './passwords';

export const emailSchema = z
  .string({ error: 'Enter your email address.' })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: 'Enter a valid email address.' }).max(254, { error: 'That email is too long.' }));

export const passwordSchema = z
  .string({ error: 'Enter a password.' })
  .min(8, { error: 'Use at least 8 characters.' })
  .max(128, { error: 'Use 128 characters or fewer.' })
  .refine((p) => !isCommonPassword(p), { error: 'That password is too common. Pick something harder to guess.' });

// Indian mobile numbers: 10 digits starting 6-9, with an optional +91 / 91 / 0 prefix.
// Stored as +91XXXXXXXXXX.
export const phoneSchema = z
  .string({ error: 'Enter your mobile number.' })
  .transform((s) => s.replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^(?:\+91|91|0)?[6-9]\d{9}$/, { error: 'Enter a valid 10-digit Indian mobile number.' }))
  .transform((s) => `+91${s.slice(-10)}`);

export const signupSchema = z.object({
  name: z
    .string({ error: 'Enter your name.' })
    .trim()
    .min(1, { error: 'Enter your name.' })
    .max(100, { error: 'Use 100 characters or fewer.' }),
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  // Login doesn't re-check password rules: old passwords must still work.
  password: z.string().min(1, { error: 'Enter your password.' }).max(128),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z
  .object({
    token: z.string().min(1).max(200),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    error: "The passwords don't match.",
    path: ['confirmPassword'],
  });

export type FieldErrors = Partial<Record<string, string>>;

/** First error message per field, for showing inline under each input. */
export function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? 'form');
    out[field] ??= issue.message;
  }
  return out;
}
