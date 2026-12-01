import { afterAll, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/db';
import { hashToken } from '../../src/server/auth/tokens';
import {
  INVALID_LINK,
  RESET_SENT,
  authenticate,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
  signup,
} from '../../src/server/auth/service';
import { STRONG_PASSWORD, cleanup, createUser, lastEmailTo, testEmail, testIp, tokenFrom } from './helpers';

afterAll(cleanup);

const NEW_PASSWORD = 'Rust-Bomber-Jacket-77';

async function requestReset(email: string) {
  expect(await requestPasswordReset({ email }, testIp())).toEqual({ ok: true, message: RESET_SENT });
  return tokenFrom(lastEmailTo(email));
}

describe('password reset', () => {
  it('resets once, logs out other sessions, and refuses the same link again', async () => {
    const user = await createUser();
    const token = await requestReset(user.email);

    const first = await resetPassword({ token, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
    expect(first.ok).toBe(true);

    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.sessionVersion).toBe(user.sessionVersion + 1);
    expect(after.emailVerified).not.toBeNull();
    expect((await authenticate({ email: user.email, password: NEW_PASSWORD }, testIp())).status).toBe('ok');
    expect((await authenticate({ email: user.email, password: STRONG_PASSWORD }, testIp())).status).toBe('invalid');

    const reuse = await resetPassword({ token, password: 'Another-Long-Pass-88', confirmPassword: 'Another-Long-Pass-88' });
    expect(reuse).toEqual({ ok: false, message: INVALID_LINK });
  });

  it('refuses an expired link', async () => {
    const user = await createUser();
    const token = await requestReset(user.email);
    await db.authToken.update({ where: { tokenHash: hashToken(token) }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await resetPassword({ token, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })).toEqual({
      ok: false,
      message: INVALID_LINK,
    });
  });

  it('a newer reset link cancels the older one', async () => {
    const user = await createUser();
    const older = await requestReset(user.email);
    const newer = await requestReset(user.email);
    expect((await resetPassword({ token: older, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })).ok).toBe(false);
    expect((await resetPassword({ token: newer, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })).ok).toBe(true);
  });

  it('only one of two simultaneous uses succeeds', async () => {
    const user = await createUser();
    const token = await requestReset(user.email);
    const results = await Promise.all([
      resetPassword({ token, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }),
      resetPassword({ token, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it('keeps the link usable when the new password is rejected', async () => {
    const user = await createUser();
    const token = await requestReset(user.email);
    const weak = await resetPassword({ token, password: 'password123', confirmPassword: 'password123' });
    expect(weak.ok).toBe(false);
    expect(!weak.ok && weak.errors?.password).toMatch(/too common/);
    const mismatch = await resetPassword({ token, password: NEW_PASSWORD, confirmPassword: 'different' });
    expect(!mismatch.ok && mismatch.errors?.confirmPassword).toMatch(/match/);
    expect((await resetPassword({ token, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })).ok).toBe(true);
  });

  it('gives the same answer for unknown emails and sends nothing', async () => {
    const email = testEmail('ghost');
    expect(await requestPasswordReset({ email }, testIp())).toEqual({ ok: true, message: RESET_SENT });
    expect(lastEmailTo(email)).toBeUndefined();
  });

  it('rejects made-up tokens', async () => {
    expect((await resetPassword({ token: 'made-up', password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })).ok).toBe(false);
  });
});

describe('email verification', () => {
  it('verifies once and refuses the link a second time', async () => {
    const email = testEmail('verify');
    await signup({ name: 'V', email, phone: '9876543210', password: STRONG_PASSWORD }, testIp());
    const token = tokenFrom(lastEmailTo(email));

    expect((await verifyEmail(token)).ok).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { email } })).emailVerified).not.toBeNull();
    expect(await verifyEmail(token)).toEqual({ ok: false, message: INVALID_LINK });
  });
});
