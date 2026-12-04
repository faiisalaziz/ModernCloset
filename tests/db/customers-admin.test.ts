import { afterAll, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/lib/db';
import { cleanup, createUser } from '../auth/helpers';

// Admin › Customers: list and search, and blocking (customers.block): reason required and audited,
// sessions ended, never yourself, never the last active admin, safe when two admins act at once.

vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (fn: () => unknown) => fn }));
const { listCustomers, parseCustomerQuery, setAccountBlocked } = await import('../../src/server/admin/customers');

const audits: string[] = [];
afterAll(async () => {
  await db.auditLog.deleteMany({ where: { entity: 'User', entityId: { in: audits } } });
  await cleanup();
});

describe('blocking accounts', () => {
  it('blocks with a reason, ends every session, and audits it; unblocking reverses it', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const customer = await createUser({ verified: true });
    audits.push(customer.id);
    expect(await setAccountBlocked(admin, { userId: customer.id, blocked: true, reason: '' })).toMatchObject({ ok: false });

    expect(await setAccountBlocked(admin, { userId: customer.id, blocked: true, reason: 'Chargeback fraud' })).toMatchObject({ ok: true });
    const after = await db.user.findUniqueOrThrow({ where: { id: customer.id } });
    expect(after.isBlocked).toBe(true);
    expect(after.sessionVersion).toBe(customer.sessionVersion + 1); // logged out everywhere
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: customer.id, action: 'user.block' } });
    expect(log.after).toMatchObject({ isBlocked: true, reason: 'Chargeback fraud' });
    expect(log.actorId).toBe(admin.id);

    expect(await setAccountBlocked(admin, { userId: customer.id, blocked: false, reason: 'Resolved with the bank' })).toMatchObject({ ok: true });
    expect((await db.user.findUniqueOrThrow({ where: { id: customer.id } })).isBlocked).toBe(false);
    expect(await db.auditLog.count({ where: { entityId: customer.id, action: 'user.unblock' } })).toBe(1);
  });

  it('refuses unknown fields, yourself, and the last active admin', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    expect(await setAccountBlocked(admin, { userId: admin.id, blocked: true, reason: 'test', role: 'CUSTOMER' })).toMatchObject({ ok: false });
    expect(await setAccountBlocked(admin, { userId: admin.id, blocked: true, reason: 'oops me' })).toMatchObject({ ok: false, message: expect.stringMatching(/own account/) });

    // Make every other admin in the test database look inactive for this check: block all but one target.
    const target = await createUser({ role: 'ADMIN' });
    audits.push(target.id);
    const others = await db.user.findMany({ where: { role: 'ADMIN', isBlocked: false, deletedAt: null, id: { not: target.id } }, select: { id: true } });
    await db.user.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { isBlocked: true } });
    try {
      expect(await setAccountBlocked(admin, { userId: target.id, blocked: true, reason: 'last one' })).toMatchObject({ ok: false, message: expect.stringMatching(/last active admin/) });
    } finally {
      await db.user.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { isBlocked: false } });
    }
    // With another active admin around, an admin can be blocked.
    expect(await setAccountBlocked(admin, { userId: target.id, blocked: true, reason: 'left the company' })).toMatchObject({ ok: true });
  });

  it('two admins blocking each other at the same moment: no deadlock, at least one admin stays active', async () => {
    const a = await createUser({ role: 'ADMIN' });
    const b = await createUser({ role: 'ADMIN' });
    audits.push(a.id, b.id);
    const results = await Promise.all([
      setAccountBlocked(a, { userId: b.id, blocked: true, reason: 'race a' }),
      setAccountBlocked(b, { userId: a.id, blocked: true, reason: 'race b' }),
    ]);
    expect(results.every((r) => typeof r.ok === 'boolean')).toBe(true);
    expect(await db.user.count({ where: { role: 'ADMIN', isBlocked: false, deletedAt: null } })).toBeGreaterThan(0);
  });
});

describe('customer list', () => {
  it('searches by email, name or phone, filters blocked, and hides deleted accounts', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const c = await createUser({ verified: true });
    audits.push(c.id);
    await db.user.update({ where: { id: c.id }, data: { name: 'Zubin Findme', phone: '9123456789' } });
    const byName = await listCustomers(parseCustomerQuery({ q: 'zubin findme' }));
    expect(byName.rows.map((r) => r.id)).toContain(c.id);
    const byPhone = await listCustomers(parseCustomerQuery({ q: '91234 56789' }));
    expect(byPhone.rows.map((r) => r.id)).toContain(c.id);

    await setAccountBlocked(admin, { userId: c.id, blocked: true, reason: 'list test' });
    expect((await listCustomers(parseCustomerQuery({ status: 'blocked', q: c.email }))).rows.map((r) => r.id)).toEqual([c.id]);

    await db.user.update({ where: { id: c.id }, data: { deletedAt: new Date() } });
    expect((await listCustomers(parseCustomerQuery({ q: c.email }))).total).toBe(0);
    expect(parseCustomerQuery({ page: '-5', status: 'weird' })).toMatchObject({ page: 1, status: 'all' });
  });
});
