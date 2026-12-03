import { describe, expect, it } from 'vitest';
import { emailServiceFromEnv, ConsoleEmailService } from '../../src/server/email';
import { renderEmail } from '../../src/server/email/outbox';
import { ResendEmailService } from '../../src/server/email/resend';
import { decryptProps, encryptProps } from '../../src/server/email/secret-props';
import { TEMPLATE_NAMES, TEMPLATES } from '../../src/server/email/templates';
import { EmailSendError } from '../../src/server/email/types';

process.env.AUTH_SECRET ||= 'unit-test-secret-unit-test-secret-1234';
const brand = { name: 'Modern Closet', siteUrl: 'https://modern-closet.example', supportEmail: 'help@modern-closet.example' };

describe('templates', () => {
  it.each(TEMPLATE_NAMES)('%s renders HTML and a plain-text version from its sample data', async (name) => {
    const { subject, html, text } = await renderEmail(name, TEMPLATES[name].sample as never, brand);
    expect(subject.length).toBeGreaterThan(5);
    expect(html).toMatch(/^<!DOCTYPE html/i);
    expect(html).toContain('Modern Closet');
    expect(html).toContain('max-width:560px'); // one column that shrinks on phones
    expect(text.length).toBeGreaterThan(40);
    expect(text).not.toMatch(/<[a-z]/i); // no HTML in the plain-text version
    // Customer emails say they are service messages, not marketing.
    if (TEMPLATES[name].audience === 'customer') expect(text).toMatch(/not marketing/);
  });

  it('only verify-email and reset-password are marked secret', () => {
    expect(TEMPLATE_NAMES.filter((n) => (TEMPLATES[n] as { secret?: boolean }).secret).sort()).toEqual(['resetPassword', 'verifyEmail']);
  });

  it('the plain-text version keeps links (button links included)', async () => {
    const { text } = await renderEmail('resetPassword', { name: 'A', link: 'https://x.example/reset-password?token=abc_DEF-123' }, brand);
    expect(text).toContain('https://x.example/reset-password?token=abc_DEF-123');
  });

  it('order confirmation shows items, totals, GST split and address', async () => {
    const { html, text } = await renderEmail('orderConfirmation', TEMPLATES.orderConfirmation.sample, brand);
    for (const s of ['WEB-2026-000123', 'Arctic Puffer Jacket', '₹6,497', 'CGST', 'SGST', 'Arjun Mehta', 'MC/26-27/000042']) {
      expect(html).toContain(s);
      expect(text).toContain(s);
    }
  });

  it('escapes customer-entered text', async () => {
    const { html } = await renderEmail('welcome', { name: '<script>alert(1)</script>', shopUrl: 'https://x.example/shop' }, brand);
    expect(html).not.toContain('<script>');
  });
});

describe('secret props', () => {
  it('round-trips, and the stored value doesn’t contain the link', () => {
    const props = { name: 'A', link: 'https://x.example/verify-email?token=SECRET123' };
    const blob = encryptProps(props);
    expect(blob).not.toContain('SECRET123');
    expect(decryptProps(blob)).toEqual(props);
  });
  it('tampering is detected', () => {
    const blob = encryptProps({ a: 1 });
    const parts = blob.split('.');
    parts[3] = parts[3]!.slice(0, -2) + (parts[3]!.endsWith('A') ? 'BB' : 'AA');
    expect(() => decryptProps(parts.join('.'))).toThrow();
  });
});

describe('Resend client', () => {
  const msg = { to: 'a@example.com', subject: 'Hi', text: 'Hello', html: '<p>Hello</p>', idempotencyKey: 'email-1' };
  const fake = (status: number, body: unknown, seen: { url?: string; init?: RequestInit }[] = []) =>
    (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;

  it('sends with the key, the idempotency key and the From address; returns the id', async () => {
    const seen: { url?: string; init?: RequestInit }[] = [];
    const svc = new ResendEmailService({ apiKey: 're_test_123', from: 'Modern Closet <orders@mail.example.com>' }, fake(200, { id: 'msg_1' }, seen));
    expect(await svc.send(msg)).toEqual({ id: 'msg_1' });
    const h = seen[0]!.init!.headers as Record<string, string>;
    expect(seen[0]!.url).toBe('https://api.resend.com/emails');
    expect(h.Authorization).toBe('Bearer re_test_123');
    expect(h['Idempotency-Key']).toBe('email-1');
    expect(JSON.parse(String(seen[0]!.init!.body))).toMatchObject({ from: 'Modern Closet <orders@mail.example.com>', to: ['a@example.com'], text: 'Hello' });
  });

  it('422 is permanent; 429 and 500 are retried; network errors are retried; the key never appears in errors', async () => {
    const err = async (svc: ResendEmailService) => svc.send(msg).then(() => null, (e: unknown) => e as EmailSendError);
    const p = await err(new ResendEmailService({ apiKey: 're_secret', from: 'x@y.z' }, fake(422, { name: 'validation_error', message: 'Invalid `to` field' })));
    expect(p).toMatchObject({ permanent: true });
    expect((await err(new ResendEmailService({ apiKey: 're_secret', from: 'x@y.z' }, fake(429, { message: 'slow down' }))))!.permanent).toBe(false);
    expect((await err(new ResendEmailService({ apiKey: 're_secret', from: 'x@y.z' }, fake(500, {}))))!.permanent).toBe(false);
    const down = new ResendEmailService({ apiKey: 're_secret', from: 'x@y.z' }, (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch);
    const n = await err(down);
    expect(n).toBeInstanceOf(EmailSendError);
    expect(n!.permanent).toBe(false);
    for (const e of [p, n]) expect(e!.message).not.toContain('re_secret');
  });

  it('chooses the provider from the environment', () => {
    expect(emailServiceFromEnv({ NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toBeInstanceOf(ConsoleEmailService);
    expect(emailServiceFromEnv({ NODE_ENV: 'test', EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_x', EMAIL_FROM: 'a@b.c' } as NodeJS.ProcessEnv)).toBeInstanceOf(ResendEmailService);
    expect(emailServiceFromEnv({ NODE_ENV: 'test', EMAIL_PROVIDER: 'resend' } as NodeJS.ProcessEnv)).toBeInstanceOf(ConsoleEmailService); // missing key: log, don't crash
  });
});
