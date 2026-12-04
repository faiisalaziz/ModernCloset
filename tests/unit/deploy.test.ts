import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { envProblems } from '../../src/lib/env';
import { scrubEvent } from '../../src/lib/sentry';
import { stagingGate } from '../../src/lib/staging-gate';
import { cloudinaryFolder } from '../../src/server/cloudinary';
import { livePaymentsAllowed, PaymentConfigError, razorpayConfig } from '../../src/server/payments/razorpay';

// Deployment safety: the startup check, live-payment switch, staging password, per-environment
// Cloudinary folders, Sentry scrubbing and the seed rule.

const good = {
  APP_ENV: 'production',
  DATABASE_URL: 'postgresql://u:p@host/db',
  AUTH_SECRET: 'x'.repeat(40),
  APP_URL: 'https://moderncloset.example',
  CRON_SECRET: 'c'.repeat(40),
  RAZORPAY_KEY_ID: 'rzp_test_abc',
  NEXT_PUBLIC_RAZORPAY_KEY_ID: 'rzp_test_abc',
  RAZORPAY_KEY_SECRET: 's',
  RAZORPAY_WEBHOOK_SECRET: 'w',
  CLOUDINARY_CLOUD_NAME: 'c',
  CLOUDINARY_API_KEY: 'k',
  CLOUDINARY_API_SECRET: 's',
  EMAIL_PROVIDER: 'resend',
  RESEND_API_KEY: 're_x',
  EMAIL_FROM: 'Shop <a@b.c>',
};

describe('startup environment check', () => {
  it('accepts a complete production configuration', () => {
    expect(envProblems(good)).toEqual([]);
  });

  it('names every missing variable without printing values', () => {
    const problems = envProblems({ APP_ENV: 'production', AUTH_SECRET: 'short-secret-value' });
    const text = problems.join('\n');
    for (const name of ['DATABASE_URL', 'APP_URL', 'CRON_SECRET', 'RAZORPAY_KEY_ID', 'RAZORPAY_WEBHOOK_SECRET', 'CLOUDINARY_API_SECRET', 'RESEND_API_KEY']) expect(text).toContain(name);
    expect(text).toContain('AUTH_SECRET is too short');
    expect(text).not.toContain('short-secret-value');
  });

  it('requires https and no path in APP_URL, and resend for email', () => {
    expect(envProblems({ ...good, APP_URL: 'http://moderncloset.example' }).join()).toContain('APP_URL');
    expect(envProblems({ ...good, APP_URL: 'https://moderncloset.example/' }).join()).toContain('APP_URL');
    expect(envProblems({ ...good, EMAIL_PROVIDER: 'console' }).join()).toContain('EMAIL_PROVIDER');
  });

  it('live payments: only on production, only with live keys; live keys never without the switch', () => {
    const liveKeys = { RAZORPAY_KEY_ID: 'rzp_live_abc', NEXT_PUBLIC_RAZORPAY_KEY_ID: 'rzp_live_abc' };
    expect(envProblems({ ...good, ...liveKeys, PAYMENTS_MODE: 'live' })).toEqual([]);
    expect(envProblems({ ...good, ...liveKeys })).toEqual([expect.stringContaining('PAYMENTS_MODE is not "live"')]);
    expect(envProblems({ ...good, PAYMENTS_MODE: 'live' })).toEqual([expect.stringContaining('needs live Razorpay keys')]);
    expect(envProblems({ ...good, ...liveKeys, PAYMENTS_MODE: 'live', APP_ENV: 'staging', STAGING_PASSWORD: 'p'.repeat(16), CLOUDINARY_FOLDER: 'modern-closet-staging' }).join()).toContain('only allowed when APP_ENV=production');
    expect(envProblems({ ...good, RAZORPAY_KEY_ID: 'rzp_test_a', NEXT_PUBLIC_RAZORPAY_KEY_ID: 'rzp_test_b' }).join()).toContain('must equal');
  });

  it('staging: needs a password and its own Cloudinary folder, and may never be indexed', () => {
    const staging = { ...good, APP_ENV: 'staging', APP_URL: 'https://staging.moderncloset.example' };
    const text = envProblems(staging).join('\n');
    expect(text).toContain('STAGING_PASSWORD is missing');
    expect(text).toContain('CLOUDINARY_FOLDER must differ');
    expect(envProblems({ ...staging, STAGING_PASSWORD: 'p'.repeat(16), CLOUDINARY_FOLDER: 'modern-closet-staging' })).toEqual([]);
    expect(envProblems({ ...staging, STAGING_PASSWORD: 'p'.repeat(16), CLOUDINARY_FOLDER: 'modern-closet-staging', ALLOW_INDEXING: 'true' }).join()).toContain('ALLOW_INDEXING');
    expect(envProblems({ ...good, STAGING_PASSWORD: 'p'.repeat(16) }).join()).toContain('STAGING_PASSWORD is set on production');
    expect(envProblems({ ...good, APP_ENV: undefined }).join()).toContain('APP_ENV');
  });
});

describe('Razorpay live switch', () => {
  afterEach(() => vi.unstubAllEnvs());
  const keys = (id: string) => {
    vi.stubEnv('RAZORPAY_KEY_ID', id);
    vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', id);
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'secret');
  };

  it('needs all three: PAYMENTS_MODE=live, APP_ENV=production and a production build', () => {
    expect(livePaymentsAllowed({ PAYMENTS_MODE: 'live', APP_ENV: 'production', NODE_ENV: 'production' })).toBe(true);
    expect(livePaymentsAllowed({ PAYMENTS_MODE: 'live', APP_ENV: 'staging', NODE_ENV: 'production' })).toBe(false);
    expect(livePaymentsAllowed({ PAYMENTS_MODE: 'live', APP_ENV: 'production', NODE_ENV: 'development' })).toBe(false);
    expect(livePaymentsAllowed({ APP_ENV: 'production', NODE_ENV: 'production' })).toBe(false);
  });

  it('refuses live keys anywhere else, and test keys once live is switched on', () => {
    keys('rzp_live_abc');
    expect(() => razorpayConfig()).toThrow(PaymentConfigError);
    vi.stubEnv('PAYMENTS_MODE', 'live');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('NODE_ENV', 'production');
    expect(razorpayConfig()).toMatchObject({ keyId: 'rzp_live_abc' });
    keys('rzp_test_abc');
    expect(() => razorpayConfig()).toThrow(/needs live Razorpay keys/);
  });
});

describe('staging password', () => {
  const basic = (user: string, pw: string) => `Basic ${btoa(`${user}:${pw}`)}`;
  it('does nothing when no password is set (production, local)', () => {
    expect(stagingGate('/', null, undefined)).toBeNull();
  });
  it('asks for the password, and accepts the right one with any user name', () => {
    const res = stagingGate('/shop', null, 'correct horse battery');
    expect(res?.status).toBe(401);
    expect(res?.headers.get('WWW-Authenticate')).toContain('Basic');
    expect(res?.headers.get('X-Robots-Tag')).toContain('noindex');
    expect(stagingGate('/shop', basic('anyone', 'wrong'), 'correct horse battery')?.status).toBe(401);
    expect(stagingGate('/shop', basic('team', 'correct horse battery'), 'correct horse battery')).toBeNull();
    expect(stagingGate('/shop', 'Basic !!!not-base64', 'correct horse battery')?.status).toBe(401);
  });
  it('lets webhooks, scheduled jobs and the health check through (they have their own secrets)', () => {
    for (const p of ['/api/webhooks/razorpay', '/api/cron/send-emails', '/api/health']) expect(stagingGate(p, null, 'pw-pw-pw-pw-pw')).toBeNull();
    for (const p of ['/api/healthz', '/api/cart', '/admin']) expect(stagingGate(p, null, 'pw-pw-pw-pw-pw')?.status).toBe(401);
  });
});

describe('Cloudinary folder per environment', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('defaults to modern-closet and follows CLOUDINARY_FOLDER', () => {
    vi.stubEnv('CLOUDINARY_FOLDER', '');
    expect(cloudinaryFolder('products/p1')).toBe('modern-closet/products/p1');
    vi.stubEnv('CLOUDINARY_FOLDER', 'modern-closet-staging');
    expect(cloudinaryFolder('returns/o1')).toBe('modern-closet-staging/returns/o1');
    vi.stubEnv('CLOUDINARY_FOLDER', '../evil');
    expect(cloudinaryFolder('content')).toBe('modern-closet/content');
  });
});

describe('Sentry scrubbing', () => {
  it('removes bodies, cookies, headers, the user and personal fields; hides guest tokens', () => {
    const e = scrubEvent({
      type: undefined,
      request: { url: 'https://x.example/order/WEB-1?t=secret-token&x=1', data: { email: 'a@b.c' }, cookies: { s: '1' }, headers: { authorization: 'x' }, query_string: 't=secret' },
      user: { email: 'a@b.c' },
      extra: { orderNumber: 'WEB-1', email: 'a@b.c', nested: { phone: '9999999999', ok: 1 } },
    } as never);
    const text = JSON.stringify(e);
    for (const leak of ['a@b.c', 'secret-token', '9999999999', 'authorization']) expect(text).not.toContain(leak);
    expect(text).toContain('WEB-1');
  });
});

describe('seed', () => {
  it('never creates products, variants or orders (only settings and reference lists)', () => {
    const seed = readFileSync(join(__dirname, '..', '..', 'prisma', 'seed.ts'), 'utf8');
    expect(seed).not.toMatch(/\.(product|productVariant|order|user)\.(create|upsert|createMany)/);
  });
});

describe('end-to-end test hooks never reach a deployed server', () => {
  it('fake API addresses are ignored when APP_ENV is set, and refused by the startup check', async () => {
    const { razorpayApiBase } = await import('../../src/server/payments/razorpay');
    const { cloudinaryApiBase } = await import('../../src/server/cloudinary');
    expect(razorpayApiBase({ RAZORPAY_API_URL: 'http://localhost:4010/v1' })).toBe('http://localhost:4010/v1');
    expect(razorpayApiBase({ RAZORPAY_API_URL: 'http://localhost:4010/v1', APP_ENV: 'production' })).toBe('https://api.razorpay.com/v1');
    expect(cloudinaryApiBase({ CLOUDINARY_API_URL: 'http://localhost:4010', APP_ENV: 'staging' })).toBe('https://api.cloudinary.com');
    const text = envProblems({ ...good, RAZORPAY_API_URL: 'http://x', CLOUDINARY_API_URL: 'http://y', EMAIL_CAPTURE_FILE: 'f' }).join('\n');
    for (const name of ['RAZORPAY_API_URL', 'CLOUDINARY_API_URL', 'EMAIL_CAPTURE_FILE']) expect(text).toContain(name);
  });

  it('captured emails only without APP_ENV', async () => {
    const { emailServiceFromEnv, CaptureEmailService } = await import('../../src/server/email');
    expect(emailServiceFromEnv({ EMAIL_PROVIDER: 'capture', EMAIL_CAPTURE_FILE: 'x.jsonl' } as never)).toBeInstanceOf(CaptureEmailService);
    expect(emailServiceFromEnv({ EMAIL_PROVIDER: 'capture', EMAIL_CAPTURE_FILE: 'x.jsonl', APP_ENV: 'production', NODE_ENV: 'production' } as never)).not.toBeInstanceOf(CaptureEmailService);
  });
});
