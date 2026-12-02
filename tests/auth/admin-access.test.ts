import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import { NextRequest } from 'next/server';
import { cleanup, createUser } from './helpers';

// Stand-in for Auth.js: each test decides which session the request carries.
let session: Session | null = null;
vi.mock('@/auth', () => ({ auth: async () => session }));

// Make redirect() observable: it throws (like the real one) with the target URL.
class Redirect extends Error {
  constructor(public url: string) {
    super(`redirect:${url}`);
  }
}
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));

const ping = await import('../../src/app/api/admin/ping/route');
const settings = await import('../../src/app/api/admin/settings/route');
const audit = await import('../../src/app/api/admin/audit-log/route');
const { requirePermission } = await import('../../src/server/auth/session');

afterAll(cleanup);
beforeEach(() => {
  session = null;
});

function signInAs(user: { id: string; role: Session['user']['role']; sessionVersion: number }) {
  session = {
    user: { id: user.id, role: user.role, email: 'x@example.com' },
    sessionVersion: user.sessionVersion,
    expires: new Date(Date.now() + 60_000).toISOString(),
  };
}

const auditReq = () => new NextRequest('http://localhost/api/admin/audit-log?pageSize=5');

describe('admin APIs', () => {
  it('logged out: 401 everywhere', async () => {
    expect((await ping.GET()).status).toBe(401);
    expect((await settings.GET()).status).toBe(401);
    expect((await audit.GET(auditReq())).status).toBe(401);
  });

  it('CUSTOMER: 403 on every admin API', async () => {
    signInAs(await createUser({ role: 'CUSTOMER' }));
    expect((await ping.GET()).status).toBe(403);
    expect((await settings.GET()).status).toBe(403);
    expect((await audit.GET(auditReq())).status).toBe(403);
  });

  it('STAFF: allowed into the portal, blocked from admin-only APIs', async () => {
    signInAs(await createUser({ role: 'STAFF' }));
    expect((await ping.GET()).status).toBe(200);
    expect((await settings.GET()).status).toBe(403);
    expect((await audit.GET(auditReq())).status).toBe(403);
  });

  it('ADMIN: allowed on all of them', async () => {
    signInAs(await createUser({ role: 'ADMIN' }));
    expect((await ping.GET()).status).toBe(200);

    const s = await settings.GET();
    expect(s.status).toBe(200);
    expect((await s.json()).settings['gst.slabs']).toBeDefined();

    const a = await audit.GET(auditReq());
    expect(a.status).toBe(200);
    expect(await a.json()).toMatchObject({ page: 1, pageSize: 5 });
  });
});

describe('admin pages gate', () => {
  it('logged out → login', async () => {
    await expect(requirePermission('admin.access', { redirect: true })).rejects.toMatchObject({ url: '/login?callbackUrl=/admin' });
  });

  it('CUSTOMER cannot open /admin → sent home', async () => {
    signInAs(await createUser({ role: 'CUSTOMER' }));
    await expect(requirePermission('admin.access', { redirect: true })).rejects.toMatchObject({ url: '/' });
  });

  it('STAFF on an admin-only page → 403 page', async () => {
    signInAs(await createUser({ role: 'STAFF' }));
    await expect(requirePermission('dashboard.view', { redirect: true })).resolves.toMatchObject({ role: 'STAFF' });
    await expect(requirePermission('settings.manage', { redirect: true })).rejects.toMatchObject({ url: '/admin/forbidden' });
  });

  it('the admin layout itself refuses a customer', async () => {
    signInAs(await createUser({ role: 'CUSTOMER' }));
    const { default: AdminLayout } = await import('../../src/app/admin/layout');
    await expect(AdminLayout({ children: null })).rejects.toMatchObject({ url: '/' });
  });
});
