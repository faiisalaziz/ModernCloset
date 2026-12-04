import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { safeCallbackUrl } from '../../src/app/(auth)/form-state';
import { contentSecurityPolicy, securityHeaders } from '../../src/lib/security-headers';
import { clientIp } from '../../src/server/auth/rate-limit';
import { emailServiceFromEnv, NoProviderEmailService } from '../../src/server/email';

// Security rules that are easy to break by accident. The "code scan" tests read the source tree so a
// new admin page, action or route without its permission check fails the build instead of shipping.

const ROOT = join(__dirname, '..', '..');
const SRC = join(ROOT, 'src');
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const rel = (f: string) => relative(ROOT, f).split(sep).join('/');
const sourceFiles = walk(SRC).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes(`${sep}generated${sep}`));

describe('security headers', () => {
  const prod = contentSecurityPolicy({ production: true });
  const directive = (csp: string, name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `)) ?? '';

  it('locks down framing, plugins, <base>, form targets and unknown origins', () => {
    expect(directive(prod, 'frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(directive(prod, 'object-src')).toBe("object-src 'none'");
    expect(directive(prod, 'base-uri')).toBe("base-uri 'self'");
    expect(directive(prod, 'form-action')).toBe("form-action 'self' https://accounts.google.com");
    expect(directive(prod, 'default-src')).toBe("default-src 'self'");
    expect(prod).not.toMatch(/(^|\s)\*(\s|;|$)/); // no wildcard origins
    expect(prod).toContain('upgrade-insecure-requests');
    // A plain-HTTP local production build must not send the browser to https://localhost.
    expect(contentSecurityPolicy({ production: true, https: false })).not.toContain('upgrade-insecure-requests');
  });

  it('allows Razorpay Checkout and Cloudinary uploads, and eval only in development', () => {
    expect(directive(prod, 'script-src')).toContain('https://checkout.razorpay.com');
    expect(directive(prod, 'script-src')).toContain('https://cdn.razorpay.com'); // Checkout loads its risk script from here
    expect(directive(prod, 'frame-src')).toContain('https://api.razorpay.com');
    expect(directive(prod, 'connect-src')).toContain('https://api.cloudinary.com');
    expect(directive(prod, 'img-src')).toContain('https://res.cloudinary.com');
    expect(prod).not.toContain("'unsafe-eval'");
    expect(contentSecurityPolicy({ production: false })).toContain("'unsafe-eval'");
  });

  it('sends HSTS only in production, and the other hardening headers always', () => {
    const names = (p: boolean) => securityHeaders({ production: p }).map((h) => h.key);
    expect(names(true)).toContain('Strict-Transport-Security');
    expect(names(false)).not.toContain('Strict-Transport-Security');
    // COOP breaks Lighthouse/PageSpeed traces (Chrome swaps process mid-load), so it's deliberately not sent.
    expect(names(true)).not.toContain('Cross-Origin-Opener-Policy');
    for (const h of ['Content-Security-Policy', 'X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy']) expect(names(false)).toContain(h);
  });
});

describe('client IP for rate limits', () => {
  const ip = (h: Record<string, string>) => clientIp(new Headers(h));
  it('ignores the visitor-controlled first x-forwarded-for entry', () => {
    expect(ip({ 'x-forwarded-for': '1.1.1.1, 203.0.113.9' })).toBe('203.0.113.9');
  });
  it('prefers Vercel’s header, then x-real-ip', () => {
    expect(ip({ 'x-vercel-forwarded-for': '198.51.100.7', 'x-real-ip': '10.0.0.1', 'x-forwarded-for': '1.1.1.1' })).toBe('198.51.100.7');
    expect(ip({ 'x-real-ip': '10.0.0.1', 'x-forwarded-for': '1.1.1.1' })).toBe('10.0.0.1');
    expect(ip({ 'x-forwarded-for': '2001:db8::1' })).toBe('2001:db8::1');
  });
  it('rejects junk instead of using it as a key', () => {
    expect(ip({ 'x-real-ip': 'x'.repeat(500) })).toBe('unknown');
    expect(ip({ 'x-forwarded-for': 'a b; drop' })).toBe('unknown');
    expect(ip({})).toBe('unknown');
  });
});

describe('redirect after login', () => {
  it('keeps paths on this site', () => {
    expect(safeCallbackUrl('/account/orders?tab=1#x')).toBe('/account/orders?tab=1#x');
    expect(safeCallbackUrl('/admin')).toBe('/admin');
  });
  it('refuses anything that could leave the site', () => {
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', '/\n/evil.example', '\\\\evil.example', 'javascript:alert(1)', '', null, undefined, `/${'a'.repeat(600)}`]) {
      expect(safeCallbackUrl(bad)).toBe('/');
    }
  });
});

describe('email in production without a provider', () => {
  afterEach(() => vi.restoreAllMocks());
  it('never prints the email (reset links) and fails so the outbox retries', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const env of [{ NODE_ENV: 'production' }, { NODE_ENV: 'production', EMAIL_PROVIDER: 'resend' }]) {
      const service = emailServiceFromEnv(env as NodeJS.ProcessEnv);
      expect(service).toBeInstanceOf(NoProviderEmailService);
      await expect(service.send({ to: 'a@b.c', subject: 'Reset', text: 'https://shop/reset-password?token=SECRET' })).rejects.toThrow();
    }
    expect(log).not.toHaveBeenCalled();
  });
});

describe('code scan', () => {
  it('every admin page checks its permission (redirecting)', () => {
    const pages = sourceFiles.filter((f) => rel(f).startsWith('src/app/admin/') && f.endsWith(`${sep}page.tsx`));
    expect(pages.length).toBeGreaterThan(20);
    const missing = pages.filter((f) => !/requirePermission\(\s*'[a-z.]+'\s*,\s*\{\s*redirect:\s*true\s*\}\s*\)/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(missing).toEqual([]);
  });

  it('every admin API route checks its permission', () => {
    const routes = sourceFiles.filter((f) => rel(f).startsWith('src/app/api/admin/') && f.endsWith(`${sep}route.ts`));
    const missing = routes.filter((f) => !/withApiAuth\(/.test(readFileSync(f, 'utf8')) || !/requirePermission\('/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(missing).toEqual([]);
  });

  it('every exported admin server action starts with a permission guard', () => {
    const files = sourceFiles.filter((f) => rel(f).startsWith('src/app/admin/') && /^['"]use server['"]/.test(readFileSync(f, 'utf8')));
    const missing: string[] = [];
    for (const f of files) {
      for (const part of readFileSync(f, 'utf8').split(/\nexport async function /).slice(1)) {
        const name = part.match(/^\w+/)![0];
        // The guard must be among the first statements, before any work.
        const head = part.split('\n').slice(0, 4).join('\n');
        if (!/guardAction\('|await guard\(\)|requirePermission\('/.test(head)) missing.push(`${rel(f)}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('every state-changing public API route checks the origin (CSRF)', () => {
    const routes = sourceFiles.filter((f) => rel(f).startsWith('src/app/api/') && f.endsWith(`${sep}route.ts`));
    // Exempt: signed by the caller (webhook, cron), Auth.js (own CSRF token), admin (GET only).
    const exempt = /^src\/app\/api\/(webhooks|cron|auth|admin)\//;
    const missing = routes
      .filter((f) => !exempt.test(rel(f)))
      .filter((f) => /export (async )?function (POST|PUT|PATCH|DELETE)|export const (POST|PUT|PATCH|DELETE)/.test(readFileSync(f, 'utf8')))
      .filter((f) => !/cartRoute\(|checkoutRoute\(|wishlistRoute\(|sameOrigin\(/.test(readFileSync(f, 'utf8')))
      .map(rel);
    expect(missing).toEqual([]);
  });

  it('admin API routes only read (changes go through guarded server actions)', () => {
    const routes = sourceFiles.filter((f) => rel(f).startsWith('src/app/api/admin/') && f.endsWith(`${sep}route.ts`));
    expect(routes.filter((f) => /export (async )?function (POST|PUT|PATCH|DELETE)|export const (POST|PUT|PATCH|DELETE)/.test(readFileSync(f, 'utf8'))).map(rel)).toEqual([]);
  });

  it('only the Razorpay key id is exposed to the browser', () => {
    const names = new Set(sourceFiles.flatMap((f) => readFileSync(f, 'utf8').match(/NEXT_PUBLIC_[A-Z0-9_]+/g) ?? []));
    expect([...names]).toEqual(['NEXT_PUBLIC_RAZORPAY_KEY_ID']);
  });

  it('raw HTML is only inserted by the escaping JSON-LD component', () => {
    const users = sourceFiles.filter((f) => readFileSync(f, 'utf8').includes('dangerouslySetInnerHTML')).map(rel);
    expect(users).toEqual(['src/components/seo/JsonLd.tsx']);
  });

  it('no string-built SQL (one reviewed exception: istDay, a regex-checked column name, never user input)', () => {
    const users = sourceFiles.filter((f) => /\$(query|execute)RawUnsafe|Prisma\.raw\(/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(users).toEqual(['src/server/reports/definition.ts']);
  });
});
