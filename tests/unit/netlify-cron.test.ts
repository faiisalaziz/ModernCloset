import { describe, expect, it, vi } from 'vitest';
import { cronRequest, runCron } from '../../netlify/lib/cron';

const SECRET = 'x'.repeat(32);

describe('Netlify scheduled functions', () => {
  it('call the live site’s cron route with the secret as a Bearer token', () => {
    expect(cronRequest('send-emails', { APP_URL: 'https://moderncloset.in', CRON_SECRET: SECRET })).toEqual({
      url: 'https://moderncloset.in/api/cron/send-emails',
      headers: { Authorization: `Bearer ${SECRET}` },
    });
    // Falls back to Netlify's own URL; a trailing slash is ignored.
    expect(cronRequest('reconcile', { URL: 'https://modern-closet.netlify.app/', CRON_SECRET: SECRET })).toMatchObject({
      url: 'https://modern-closet.netlify.app/api/cron/reconcile',
    });
  });

  it('refuse to run without an https address or a proper secret', () => {
    expect(cronRequest('housekeeping', { APP_URL: 'http://moderncloset.in', CRON_SECRET: SECRET })).toHaveProperty('error');
    expect(cronRequest('housekeeping', { APP_URL: 'https://moderncloset.in', CRON_SECRET: 'short' })).toHaveProperty('error');
    expect(cronRequest('housekeeping', {})).toHaveProperty('error');
  });

  it('report the route’s result and never log the secret', async () => {
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((m: string) => void logs.push(m));
    vi.spyOn(console, 'error').mockImplementation((m: string) => void logs.push(m));
    const ok = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    expect((await runCron('expire-orders', { APP_URL: 'https://moderncloset.in', CRON_SECRET: SECRET }, ok)).status).toBe(200);
    expect(ok).toHaveBeenCalledWith('https://moderncloset.in/api/cron/expire-orders', expect.objectContaining({ headers: { Authorization: `Bearer ${SECRET}` } }));

    const failing = vi.fn(async () => new Response('{"ok":false}', { status: 401 }));
    expect((await runCron('expire-orders', { APP_URL: 'https://moderncloset.in', CRON_SECRET: SECRET }, failing)).status).toBe(500);
    const down = vi.fn(async () => Promise.reject(new Error('network down')));
    expect((await runCron('expire-orders', { APP_URL: 'https://moderncloset.in', CRON_SECRET: SECRET }, down)).status).toBe(500);

    expect(logs.join('\n')).not.toContain(SECRET);
    vi.restoreAllMocks();
  });
});
