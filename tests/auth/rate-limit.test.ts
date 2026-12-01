import { afterAll, describe, expect, it } from 'vitest';
import { RateLimitError } from '../../src/server/auth/rate-limit';
import { authenticate, requestPasswordReset, signup } from '../../src/server/auth/service';
import { STRONG_PASSWORD, cleanup, createUser, testEmail, testIp } from './helpers';

afterAll(cleanup);

describe('rate limits', () => {
  it('blocks the 6th login attempt for one email within 15 minutes, even from different IPs', async () => {
    const user = await createUser();
    for (let i = 0; i < 5; i++) {
      expect((await authenticate({ email: user.email, password: 'Wrong-Password-123' }, testIp())).status).toBe('invalid');
    }
    // Even the correct password is refused while limited.
    await expect(authenticate({ email: user.email, password: STRONG_PASSWORD }, testIp())).rejects.toBeInstanceOf(RateLimitError);
  });

  it('blocks the 21st login attempt from one IP across many emails', async () => {
    const ip = testIp();
    for (let i = 0; i < 20; i++) {
      await authenticate({ email: testEmail('spray'), password: 'Wrong-Password-123' }, ip);
    }
    await expect(authenticate({ email: testEmail('spray'), password: 'x' }, ip)).rejects.toBeInstanceOf(RateLimitError);
  });

  it('a successful login clears that email’s failed attempts', async () => {
    const user = await createUser();
    for (let i = 0; i < 4; i++) await authenticate({ email: user.email, password: 'Wrong-Password-123' }, testIp());
    expect((await authenticate({ email: user.email, password: STRONG_PASSWORD }, testIp())).status).toBe('ok');
    for (let i = 0; i < 4; i++) await authenticate({ email: user.email, password: 'Wrong-Password-123' }, testIp());
    expect((await authenticate({ email: user.email, password: STRONG_PASSWORD }, testIp())).status).toBe('ok');
  });

  it('blocks the 6th signup from one IP', async () => {
    const ip = testIp();
    const input = () => ({ name: 'A', email: testEmail('su'), phone: '9876543210', password: STRONG_PASSWORD });
    for (let i = 0; i < 5; i++) expect((await signup(input(), ip)).ok).toBe(true);
    await expect(signup(input(), ip)).rejects.toBeInstanceOf(RateLimitError);
  });

  it('blocks the 4th forgot-password request for one email', async () => {
    const email = testEmail('forgot');
    for (let i = 0; i < 3; i++) expect((await requestPasswordReset({ email }, testIp())).ok).toBe(true);
    await expect(requestPasswordReset({ email }, testIp())).rejects.toBeInstanceOf(RateLimitError);
  });
});
