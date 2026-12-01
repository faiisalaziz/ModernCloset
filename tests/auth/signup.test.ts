import { afterAll, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/db';
import { SIGNUP_SENT, signup } from '../../src/server/auth/service';
import { STRONG_PASSWORD, cleanup, lastEmailTo, testEmail, testIp } from './helpers';

afterAll(cleanup);

const valid = () => ({ name: 'Arjun Mehta', email: testEmail('signup'), phone: '98765 43210', password: STRONG_PASSWORD });

describe('signup', () => {
  it('creates an unverified customer with a hashed password and sends a verification link', async () => {
    const input = valid();
    const result = await signup({ ...input, email: `  ${input.email.toUpperCase()} ` }, testIp());
    expect(result).toEqual({ ok: true, message: SIGNUP_SENT });

    const user = await db.user.findUniqueOrThrow({ where: { email: input.email } }); // trimmed + lower-cased
    expect(user.role).toBe('CUSTOMER');
    expect(user.emailVerified).toBeNull();
    expect(user.phone).toBe('+919876543210');
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.passwordHash).not.toContain(STRONG_PASSWORD);

    const email = lastEmailTo(input.email);
    expect(email?.text).toContain('/verify-email?token=');
    const tokens = await db.authToken.findMany({ where: { userId: user.id } });
    expect(tokens).toHaveLength(1);
    expect(email?.text).not.toContain(tokens[0]!.tokenHash); // only the hash is stored
  });

  it('gives the same answer for an existing email and emails the owner instead', async () => {
    const input = valid();
    await signup(input, testIp());
    const again = await signup({ ...input, name: 'Someone Else', password: 'Another-Strong-Pass-9' }, testIp());

    expect(again).toEqual({ ok: true, message: SIGNUP_SENT });
    expect(await db.user.count({ where: { email: input.email } })).toBe(1);
    expect(lastEmailTo(input.email)?.subject).toMatch(/tried to sign up/);
  });

  it.each([
    ['too short', 'Ab1!xyz', /at least 8/],
    ['common', 'password123', /too common/],
    ['common, any case', 'PassWord123', /too common/],
  ])('rejects a %s password', async (_label, password, message) => {
    const result = await signup({ ...valid(), password }, testIp());
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors?.password).toMatch(message);
  });

  it('rejects an invalid email and phone with field errors', async () => {
    const result = await signup({ ...valid(), email: 'not-an-email', phone: '12345' }, testIp());
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors?.email).toBeTruthy();
    expect(result.errors?.phone).toMatch(/Indian mobile/);
  });
});
