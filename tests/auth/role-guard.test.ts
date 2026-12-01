import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import { db } from '../../src/lib/db';
import { cleanup, createUser } from './helpers';

// Stand-in for Auth.js: each test decides which session the request carries.
let session: Session | null = null;
vi.mock('@/auth', () => ({ auth: async () => session }));

const { GET } = await import('../../src/app/api/admin/ping/route');
const { requireVerifiedUser, EmailNotVerifiedError } = await import('../../src/server/auth/session');

afterAll(cleanup);
beforeEach(() => {
  session = null;
});

function sessionFor(user: { id: string; role: Session['user']['role']; sessionVersion: number }): Session {
  return {
    user: { id: user.id, role: user.role, email: 'x@example.com' },
    sessionVersion: user.sessionVersion,
    expires: new Date(Date.now() + 60_000).toISOString(),
  };
}

describe('GET /api/admin/ping (STAFF or ADMIN only)', () => {
  it('401 without a session', async () => {
    expect((await GET()).status).toBe(401);
  });

  it('403 for a customer', async () => {
    session = sessionFor(await createUser({ role: 'CUSTOMER' }));
    expect((await GET()).status).toBe(403);
  });

  it.each(['STAFF', 'ADMIN'] as const)('200 for %s', async (role) => {
    session = sessionFor(await createUser({ role }));
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, role });
  });

  it('uses the role from the database, not the cookie (demoted staff lose access at once)', async () => {
    const staff = await createUser({ role: 'STAFF' });
    session = sessionFor(staff);
    await db.user.update({ where: { id: staff.id }, data: { role: 'CUSTOMER' } });
    expect((await GET()).status).toBe(403);
  });

  it('a customer whose cookie claims ADMIN is still refused', async () => {
    const customer = await createUser({ role: 'CUSTOMER' });
    session = sessionFor({ ...customer, role: 'ADMIN' });
    expect((await GET()).status).toBe(403);
  });

  it('401 for a blocked admin', async () => {
    session = sessionFor(await createUser({ role: 'ADMIN', isBlocked: true }));
    expect((await GET()).status).toBe(401);
  });

  it('401 after a password change (old session version)', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    session = sessionFor(admin);
    await db.user.update({ where: { id: admin.id }, data: { sessionVersion: { increment: 1 } } });
    expect((await GET()).status).toBe(401);
  });
});

describe('requireVerifiedUser (used before placing an order)', () => {
  it('refuses an unverified user and allows a verified one', async () => {
    session = sessionFor(await createUser({ verified: false }));
    await expect(requireVerifiedUser()).rejects.toBeInstanceOf(EmailNotVerifiedError);
    session = sessionFor(await createUser({ verified: true }));
    await expect(requireVerifiedUser()).resolves.toMatchObject({ role: 'CUSTOMER' });
  });
});
