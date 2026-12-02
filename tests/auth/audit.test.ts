import { afterAll, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/db';
import { logAudit, parseAuditQuery, queryAuditLog, redact } from '../../src/server/audit';
import { createAdmin } from '../../src/server/admin/create-admin';
import { verifyPassword } from '../../src/server/auth/passwords';
import { RUN, cleanup, createUser, testEmail } from './helpers';

const ENTITY = `TestEntity-${RUN}`;

afterAll(async () => {
  await db.auditLog.deleteMany({ where: { OR: [{ entity: ENTITY }, { entity: 'User', after: { path: ['email'], string_contains: `@test-${RUN}.example.com` } }] } });
  await cleanup();
});

describe('logAudit', () => {
  it('writes an entry with actor, before/after and IP, and hides secrets', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const entry = await logAudit({
      actor: admin,
      action: 'product.update',
      entity: ENTITY,
      entityId: 'p1',
      before: { price: 149_900, passwordHash: 'abc', nested: { apiToken: 'xyz', size: 'M' } },
      after: { price: 129_900, updatedAt: new Date('2026-12-01T10:00:00Z') },
      ip: '203.0.113.7',
    });

    const saved = await db.auditLog.findUniqueOrThrow({ where: { id: entry.id } });
    expect(saved).toMatchObject({ actorId: admin.id, action: 'product.update', entity: ENTITY, entityId: 'p1', ip: '203.0.113.7' });
    expect(saved.before).toEqual({ price: 149_900, passwordHash: '[redacted]', nested: { apiToken: '[redacted]', size: 'M' } });
    expect(saved.after).toEqual({ price: 129_900, updatedAt: '2026-12-01T10:00:00.000Z' });
  });

  it('is saved or rolled back together with the change inside a transaction', async () => {
    await expect(
      db.$transaction(async (tx) => {
        await logAudit({ tx, actor: null, action: 'test.rollback', entity: ENTITY, entityId: 'rb', ip: null });
        throw new Error('change failed');
      }),
    ).rejects.toThrow('change failed');
    expect(await db.auditLog.count({ where: { entity: ENTITY, entityId: 'rb' } })).toBe(0);
  });

  it('can be filtered and searched', async () => {
    await logAudit({ actor: null, action: 'order.status.change', entity: ENTITY, entityId: 'o-42', ip: null });
    const { rows, total } = await queryAuditLog(parseAuditQuery({ entity: ENTITY, action: 'order.status' }));
    expect(total).toBe(1);
    expect(rows[0]?.entityId).toBe('o-42');
    const search = await queryAuditLog(parseAuditQuery({ q: 'o-42', entity: ENTITY }));
    expect(search.total).toBe(1);
  });

  it('ignores junk query params instead of failing', () => {
    expect(parseAuditQuery({ page: '-3', pageSize: '100000', sort: 'passwordHash', from: 'not-a-date' })).toMatchObject({
      page: 1,
      pageSize: 25,
      sort: 'createdAt',
    });
  });

  it('redact leaves normal values alone', () => {
    expect(redact({ a: 1, b: [{ c: 'x' }], d: null })).toEqual({ a: 1, b: [{ c: 'x' }], d: null });
    expect(redact(undefined)).toBeUndefined();
  });
});

describe('createAdmin', () => {
  it('creates an ADMIN with a password and writes an audit entry', async () => {
    const email = testEmail('first-admin');
    const result = await createAdmin({ email, name: 'Owner', password: 'Quilted-Puffer-Owner-1' });
    expect(result).toMatchObject({ created: true, role: 'ADMIN', setPasswordToken: undefined });

    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(user.emailVerified).not.toBeNull();
    expect(await verifyPassword(user.passwordHash!, 'Quilted-Puffer-Owner-1')).toBe(true);

    const entry = await db.auditLog.findFirstOrThrow({ where: { entity: 'User', entityId: user.id } });
    expect(entry).toMatchObject({ action: 'user.create', actorId: null });
    expect(JSON.stringify(entry.after)).not.toContain('Quilted');
  });

  it('promotes an existing customer to STAFF and gives a set-password link when they have no password', async () => {
    const customer = await createUser({ role: 'CUSTOMER', isBlocked: true });
    await db.user.update({ where: { id: customer.id }, data: { passwordHash: null } });

    const result = await createAdmin({ email: customer.email, role: 'STAFF' });
    expect(result).toMatchObject({ created: false, role: 'STAFF' });
    expect(result.setPasswordToken).toBeTruthy();

    const user = await db.user.findUniqueOrThrow({ where: { id: customer.id } });
    expect(user).toMatchObject({ role: 'STAFF', isBlocked: false });
    const entry = await db.auditLog.findFirstOrThrow({ where: { entity: 'User', entityId: user.id } });
    expect(entry).toMatchObject({ action: 'user.role.grant', before: { role: 'CUSTOMER', isBlocked: true } });
  });

  it('rejects a weak password', async () => {
    await expect(createAdmin({ email: testEmail('weak'), password: 'password123' })).rejects.toThrow(/too common/);
  });
});
