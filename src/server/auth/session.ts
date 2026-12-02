// Use these in server components, route handlers and server actions.
// They always re-read the user from the database, so blocking a user, changing
// their role or changing their password takes effect on the next request.
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { db } from '@/lib/db';
import type { Role } from '@/generated/prisma/client';
import { can, type Permission } from '@/lib/permissions';

export class AuthRequiredError extends Error {
  status = 401 as const;
  constructor() {
    super('Please log in.');
    this.name = 'AuthRequiredError';
  }
}

export class ForbiddenError extends Error {
  status = 403 as const;
  constructor(message = "You don't have access to this.") {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class EmailNotVerifiedError extends ForbiddenError {
  constructor() {
    super('Please confirm your email address first.');
    this.name = 'EmailNotVerifiedError';
  }
}

const userSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  emailVerified: true,
  isBlocked: true,
  sessionVersion: true,
  deletedAt: true,
} as const;

export type CurrentUser = { id: string; name: string | null; email: string; phone: string | null; role: Role; emailVerified: Date | null };

/** The logged-in user, or null. Cached per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  const user = await db.user.findUnique({ where: { id }, select: userSelect });
  // Gone, blocked, account deleted, or the password changed since this session was created.
  if (!user || user.isBlocked || user.deletedAt || user.sessionVersion !== session.sessionVersion) return null;
  return { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role, emailVerified: user.emailVerified };
});

type GuardOptions = {
  /** In pages: redirect to /login (or home when forbidden) instead of throwing. */
  redirect?: boolean;
};

export async function requireUser(opts: GuardOptions = {}): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    if (opts.redirect) redirect('/login');
    throw new AuthRequiredError();
  }
  return user;
}

export async function requireRole(roles: readonly Role[], opts: GuardOptions = {}): Promise<CurrentUser> {
  const user = await requireUser(opts);
  if (!roles.includes(user.role)) {
    if (opts.redirect) redirect('/');
    throw new ForbiddenError();
  }
  return user;
}

/** Use before placing an order: logged in AND email confirmed. */
export async function requireVerifiedUser(opts: GuardOptions = {}): Promise<CurrentUser> {
  const user = await requireUser(opts);
  if (!user.emailVerified) {
    if (opts.redirect) redirect('/verify-email');
    throw new EmailNotVerifiedError();
  }
  return user;
}

export const STAFF_ROLES = ['STAFF', 'ADMIN'] as const satisfies readonly Role[];

/**
 * Admin gate: the user must be logged in, allowed into the admin portal, and hold
 * `permission`. Call it at the top of EVERY admin page, route handler and server action
 * (the admin layout alone isn't enough: Next.js doesn't re-run layouts on navigation).
 *
 * With `{ redirect: true }` (pages): logged out → /login, customers → home,
 * staff missing the permission → /admin/forbidden. Otherwise it throws (401/403).
 */
export async function requirePermission(permission: Permission, opts: GuardOptions = {}): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    if (opts.redirect) redirect('/login?callbackUrl=/admin');
    throw new AuthRequiredError();
  }
  if (!can(user, permission)) {
    if (opts.redirect) redirect(can(user, 'admin.access') ? '/admin/forbidden' : '/');
    throw new ForbiddenError();
  }
  return user;
}

/**
 * Wraps a route handler so auth errors become JSON 401/403 responses:
 *   export const GET = withApiAuth(async () => { await requireRole(STAFF_ROLES); ... });
 */
export function withApiAuth<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (e) {
      if (e instanceof AuthRequiredError || e instanceof ForbiddenError) {
        return Response.json({ error: e.message }, { status: e.status });
      }
      throw e;
    }
  };
}
