import { afterAll, describe, expect, it } from 'vitest';
import { authenticate } from '../../src/server/auth/service';
import { STRONG_PASSWORD, cleanup, createUser, testEmail, testIp } from './helpers';

afterAll(cleanup);

describe('login', () => {
  it('accepts the right password, case-insensitive email', async () => {
    const user = await createUser({ verified: true });
    const result = await authenticate({ email: user.email.toUpperCase(), password: STRONG_PASSWORD }, testIp());
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.user.id).toBe(user.id);
      expect(result.user.role).toBe('CUSTOMER');
    }
  });

  it('lets an unverified user log in (verification is needed only to order)', async () => {
    const user = await createUser({ verified: false });
    expect((await authenticate({ email: user.email, password: STRONG_PASSWORD }, testIp())).status).toBe('ok');
  });

  it('rejects a wrong password with the same result as an unknown email', async () => {
    const user = await createUser();
    const wrong = await authenticate({ email: user.email, password: 'Wrong-Password-123' }, testIp());
    const unknown = await authenticate({ email: testEmail('nobody'), password: 'Wrong-Password-123' }, testIp());
    expect(wrong).toEqual({ status: 'invalid' });
    expect(unknown).toEqual({ status: 'invalid' });
  });

  it('refuses blocked users, but only reveals it when the password is right', async () => {
    const user = await createUser({ isBlocked: true });
    expect(await authenticate({ email: user.email, password: STRONG_PASSWORD }, testIp())).toEqual({ status: 'blocked' });
    expect(await authenticate({ email: user.email, password: 'Wrong-Password-123' }, testIp())).toEqual({ status: 'invalid' });
  });

  it('rejects users with no password (Google-only accounts)', async () => {
    const user = await createUser();
    const { db } = await import('../../src/lib/db');
    await db.user.update({ where: { id: user.id }, data: { passwordHash: null } });
    expect(await authenticate({ email: user.email, password: STRONG_PASSWORD }, testIp())).toEqual({ status: 'invalid' });
  });
});
