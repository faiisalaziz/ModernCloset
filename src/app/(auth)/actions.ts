'use server';

import { headers } from 'next/headers';
import { AuthError, CredentialsSignin } from 'next-auth';
import { signIn, signOut } from '@/auth';
import { db } from '@/lib/db';
import { can } from '@/lib/permissions';
import { RateLimitError, clientIp } from '@/server/auth/rate-limit';
import * as service from '@/server/auth/service';
import { getCurrentUser } from '@/server/auth/session';
import { fieldErrors, loginSchema } from '@/server/auth/validation';
import { safeCallbackUrl, type FormState } from './form-state';

const TOO_MANY = 'Too many attempts. Please wait a few minutes and try again.';

async function ip() {
  return clientIp(await headers());
}

function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === 'string' ? v : '';
}

/** Runs a service call and turns rate-limit errors into a friendly message. */
async function run(fn: () => Promise<service.ActionResult>, values?: Record<string, string>): Promise<FormState> {
  try {
    return { ...(await fn()), values };
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, message: TOO_MANY, values };
    throw e;
  }
}

export async function signupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = { name: str(formData, 'name'), email: str(formData, 'email'), phone: str(formData, 'phone') };
  const input = { ...values, password: str(formData, 'password') };
  return run(async () => service.signup(input, await ip()), values);
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = str(formData, 'email');
  const password = str(formData, 'password');
  const values = { email };

  const parsed = loginSchema.safeParse({ email, password });
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error), values };

  // No particular page requested? Staff and admins land on the dashboard, customers on the store.
  // (Only used after a successful login, so it reveals nothing about the account.)
  let redirectTo = safeCallbackUrl(str(formData, 'callbackUrl'));
  if (redirectTo === '/') {
    const account = await db.user.findUnique({ where: { email: parsed.data.email }, select: { role: true } });
    if (account && can(account, 'admin.access')) redirectTo = '/admin';
  }

  try {
    // On success this throws a redirect, which Next.js handles.
    await signIn('credentials', { email, password, redirectTo });
    return { ok: true };
  } catch (e) {
    if (e instanceof CredentialsSignin) {
      if (e.code === 'rate_limited') return { ok: false, message: TOO_MANY, values };
      if (e.code === 'blocked') return { ok: false, message: 'This account has been disabled. Please contact support.', values };
      return { ok: false, message: 'Email or password is incorrect.', values };
    }
    if (e instanceof AuthError) return { ok: false, message: 'Something went wrong. Please try again.', values };
    throw e;
  }
}

export async function googleAction(formData: FormData) {
  await signIn('google', { redirectTo: safeCallbackUrl(str(formData, 'callbackUrl')) });
}

export async function logoutAction() {
  await signOut({ redirectTo: '/' });
}

export async function forgotPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = { email: str(formData, 'email') };
  return run(async () => service.requestPasswordReset(values, await ip()), values);
}

export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(() =>
    service.resetPassword({
      token: str(formData, 'token'),
      password: str(formData, 'password'),
      confirmPassword: str(formData, 'confirmPassword'),
    }),
  );
}

export async function verifyEmailAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(() => service.verifyEmail(str(formData, 'token')));
}

export async function resendVerificationAction(): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: 'Please log in first.' };
  return run(() => service.resendVerification(user.id));
}
