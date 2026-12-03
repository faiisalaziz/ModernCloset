// Auth business logic. Framework-free (no Next.js or Auth.js imports) so it can be
// tested directly; the server actions and the Auth.js config call into it.
import { db } from '@/lib/db';
import { Prisma, type Role } from '@/generated/prisma/client';
import { createHash } from 'node:crypto';
import { istYmd } from '@/lib/ist';
import { kickEmails, queueEmail } from '@/server/email/outbox';
import { burnPasswordCheck, hashPassword, verifyPassword } from './passwords';
import { LIMITS, enforceLimits, resetLimit } from './rate-limit';
import { consumeToken, issueToken } from './tokens';
import {
  fieldErrors,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  signupSchema,
  type FieldErrors,
} from './validation';

export type ActionResult = { ok: true; message?: string } | { ok: false; message?: string; errors?: FieldErrors };

// Same wording whatever happened, so nobody can learn which emails have accounts.
export const SIGNUP_SENT = 'Check your email: we sent a link to finish setting up your account.';
export const RESET_SENT = "If that email has an account, we've sent a link to reset the password. It expires in 1 hour.";
export const INVALID_LINK = 'This link is invalid, expired or already used. Request a new one.';

export function appUrl(path: string) {
  const base = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  return `${base}${path}`;
}

/** A short, non-secret id for a token, so each new link is its own email (and a retry isn't). */
const tokenRef = (token: string) => createHash('sha256').update(token).digest('hex').slice(0, 16);

async function sendVerificationEmail(user: { id: string; email: string; name: string | null }) {
  const token = await issueToken(user.id, 'EMAIL_VERIFY');
  // The link is stored encrypted in the outbox and wiped once sent.
  await queueEmail(db, { event: `auth.verify:${tokenRef(token)}`, template: 'verifyEmail', to: user.email, props: { name: user.name, link: appUrl(`/verify-email?token=${token}`) } });
  await kickEmails();
}

/** Welcome, once per account, after the email address is confirmed. */
async function sendWelcome(user: { id: string; email: string; name: string | null }) {
  await queueEmail(db, { event: `user.welcome:${user.id}`, template: 'welcome', to: user.email, props: { name: user.name, shopUrl: appUrl('/shop') } });
  await kickEmails();
}

// ───────────────────────── Signup ─────────────────────────

export async function signup(input: Record<string, unknown>, ip: string): Promise<ActionResult> {
  await enforceLimits(LIMITS.signupIp(ip));
  const parsed = signupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const { name, email, phone, password } = parsed.data;
  await enforceLimits(LIMITS.signupEmail(email));

  // Hash before looking the email up, so both paths take the same time.
  const passwordHash = await hashPassword(password);
  const existing = await db.user.findUnique({ where: { email }, select: { id: true, isBlocked: true } });

  if (existing) {
    // Tell the real owner, not the person on the form.
    if (!existing.isBlocked) {
      // At most one of these per address per day.
      await queueEmail(db, { event: `auth.signup-existing:${istYmd(new Date())}`, template: 'signupExisting', to: email, props: { loginUrl: appUrl('/login'), resetUrl: appUrl('/forgot-password') } });
      await kickEmails();
    }
    return { ok: true, message: SIGNUP_SENT };
  }

  try {
    const user = await db.user.create({
      data: { name, email, phone, passwordHash },
      select: { id: true, email: true, name: true },
    });
    await sendVerificationEmail(user);
  } catch (e) {
    // Two signups for the same email at once: treat the loser like "already exists".
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
  }
  return { ok: true, message: SIGNUP_SENT };
}

// ───────────────────────── Login ─────────────────────────

export type AuthenticatedUser = { id: string; email: string; name: string | null; role: Role; sessionVersion: number };

export type LoginOutcome = { status: 'ok'; user: AuthenticatedUser } | { status: 'invalid' } | { status: 'blocked' };

/** Checks email + password. Throws RateLimitError when there have been too many attempts. */
export async function authenticate(input: Record<string, unknown>, ip: string): Promise<LoginOutcome> {
  const parsed = loginSchema.safeParse(input);
  await enforceLimits(LIMITS.loginIp(ip), ...(parsed.success ? [LIMITS.loginEmail(parsed.data.email)] : []));
  if (!parsed.success) return { status: 'invalid' };
  const { email, password } = parsed.data;

  const user = await db.user.findUnique({ where: { email } });
  if (!user?.passwordHash) {
    await burnPasswordCheck(password);
    return { status: 'invalid' };
  }
  if (!(await verifyPassword(user.passwordHash, password))) return { status: 'invalid' };
  // Only someone who knows the password learns the account is blocked.
  if (user.isBlocked) return { status: 'blocked' };

  await resetLimit(LIMITS.loginEmail(email));
  return {
    status: 'ok',
    user: { id: user.id, email: user.email, name: user.name, role: user.role, sessionVersion: user.sessionVersion },
  };
}

// ───────────────────────── Password reset ─────────────────────────

export async function requestPasswordReset(input: Record<string, unknown>, ip: string): Promise<ActionResult> {
  await enforceLimits(LIMITS.forgotIp(ip));
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const { email } = parsed.data;
  await enforceLimits(LIMITS.forgotEmail(email));

  const user = await db.user.findUnique({ where: { email }, select: { id: true, name: true, isBlocked: true } });
  if (user && !user.isBlocked) {
    const token = await issueToken(user.id, 'PASSWORD_RESET');
    await queueEmail(db, { event: `auth.reset:${tokenRef(token)}`, template: 'resetPassword', to: email, props: { name: user.name, link: appUrl(`/reset-password?token=${token}`) } });
    await kickEmails();
  }
  return { ok: true, message: RESET_SENT };
}

export async function resetPassword(input: Record<string, unknown>): Promise<ActionResult> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error);
    if (errors.token) return { ok: false, message: INVALID_LINK };
    return { ok: false, errors };
  }
  const { token, password } = parsed.data;
  const passwordHash = await hashPassword(password);

  const userId = await consumeToken(token, 'PASSWORD_RESET');
  if (!userId) return { ok: false, message: INVALID_LINK };

  const user = await db.user.findUnique({ where: { id: userId }, select: { emailVerified: true } });
  await db.user.update({
    where: { id: userId },
    data: {
      passwordHash,
      sessionVersion: { increment: 1 }, // logs out every existing session
      // They just proved they can read this inbox.
      emailVerified: user?.emailVerified ?? new Date(),
    },
  });
  return { ok: true, message: 'Your password has been changed. You can log in now.' };
}

/** For the account page (later): change password while logged in. Logs out all sessions. */
export async function changePassword(userId: string, currentPassword: string, newPassword: string): Promise<ActionResult> {
  const parsed = resetPasswordSchema.safeParse({ token: 'n/a', password: newPassword, confirmPassword: newPassword });
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const user = await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user?.passwordHash || !(await verifyPassword(user.passwordHash, currentPassword))) {
    return { ok: false, errors: { currentPassword: 'Your current password is incorrect.' } };
  }
  await db.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(newPassword), sessionVersion: { increment: 1 } },
  });
  return { ok: true, message: 'Password changed. Please log in again.' };
}

// ───────────────────────── Email verification ─────────────────────────

export async function verifyEmail(token: string): Promise<ActionResult> {
  const userId = await consumeToken(token, 'EMAIL_VERIFY');
  if (!userId) return { ok: false, message: INVALID_LINK };
  const user = await db.user.update({ where: { id: userId }, data: { emailVerified: new Date() }, select: { id: true, email: true, name: true } });
  await sendWelcome(user);
  return { ok: true, message: 'Your email is confirmed. Thanks!' };
}

export async function resendVerification(userId: string): Promise<ActionResult> {
  await enforceLimits(LIMITS.verifyResend(userId));
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, name: true, emailVerified: true } });
  if (!user) return { ok: false, message: 'Please log in again.' };
  if (user.emailVerified) return { ok: true, message: 'Your email is already confirmed.' };
  await sendVerificationEmail(user);
  return { ok: true, message: `We sent a new link to ${user.email}.` };
}

// ───────────────────────── Google ─────────────────────────

export type GoogleProfile = { sub: string; email: string; email_verified: boolean; name?: string | null };

/**
 * Finds or creates the user for a Google login and links the Google account.
 * Google has verified the email, so an existing account with that email is linked.
 * Returns null when the login must be refused.
 */
export async function findOrCreateGoogleUser(profile: GoogleProfile): Promise<AuthenticatedUser | 'blocked' | null> {
  if (!profile.sub || !profile.email || profile.email_verified !== true) return null;
  const email = profile.email.trim().toLowerCase();
  const select = { id: true, email: true, name: true, role: true, sessionVersion: true, isBlocked: true, emailVerified: true } as const;

  const linked = await db.oAuthAccount.findUnique({
    where: { provider_providerAccountId: { provider: 'google', providerAccountId: profile.sub } },
    select: { user: { select } },
  });
  let user = linked?.user ?? (await db.user.findUnique({ where: { email }, select }));

  if (!user) {
    user = await db.user.create({ data: { email, name: profile.name ?? null, emailVerified: new Date() }, select });
    await sendWelcome(user);
  } else if (!user.emailVerified) {
    // An unverified password account with this email may have been created by someone
    // else to hijack it later. Google just proved who owns the inbox, so drop that
    // password and end its sessions; the owner can set a password via "forgot password".
    user = await db.user.update({
      where: { id: user.id },
      data: { emailVerified: new Date(), passwordHash: null, sessionVersion: { increment: 1 } },
      select,
    });
  }
  if (user.isBlocked) return 'blocked';

  if (!linked) {
    await db.oAuthAccount.upsert({
      where: { provider_providerAccountId: { provider: 'google', providerAccountId: profile.sub } },
      create: { provider: 'google', providerAccountId: profile.sub, userId: user.id },
      update: {},
    });
  }
  return { id: user.id, email: user.email, name: user.name, role: user.role, sessionVersion: user.sessionVersion };
}
