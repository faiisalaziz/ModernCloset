import { db } from '@/lib/db';

export type Limit = { key: string; max: number; windowMs: number };

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

// Attempts allowed per window. Each action is limited by IP and by email.
export const LIMITS = {
  loginIp: (ip: string): Limit => ({ key: `login:ip:${ip}`, max: 20, windowMs: 15 * MIN }),
  loginEmail: (email: string): Limit => ({ key: `login:email:${email}`, max: 5, windowMs: 15 * MIN }),
  signupIp: (ip: string): Limit => ({ key: `signup:ip:${ip}`, max: 5, windowMs: HOUR }),
  signupEmail: (email: string): Limit => ({ key: `signup:email:${email}`, max: 3, windowMs: HOUR }),
  forgotIp: (ip: string): Limit => ({ key: `forgot:ip:${ip}`, max: 10, windowMs: HOUR }),
  forgotEmail: (email: string): Limit => ({ key: `forgot:email:${email}`, max: 3, windowMs: HOUR }),
  verifyResend: (userId: string): Limit => ({ key: `verify:user:${userId}`, max: 3, windowMs: HOUR }),
  // Storefront
  pincodeIp: (ip: string): Limit => ({ key: `pincode:ip:${ip}`, max: 60, windowMs: 10 * MIN }),
  stockAlertIp: (ip: string): Limit => ({ key: `stockalert:ip:${ip}`, max: 20, windowMs: HOUR }),
  stockAlertEmail: (email: string): Limit => ({ key: `stockalert:email:${email}`, max: 10, windowMs: HOUR }),
  cartReadIp: (ip: string): Limit => ({ key: `cart:read:${ip}`, max: 300, windowMs: 5 * MIN }),
  cartWriteIp: (ip: string): Limit => ({ key: `cart:write:${ip}`, max: 60, windowMs: MIN }),
  quoteIp: (ip: string): Limit => ({ key: `checkout:quote:${ip}`, max: 120, windowMs: 5 * MIN }),
  orderIp: (ip: string): Limit => ({ key: `checkout:order:${ip}`, max: 20, windowMs: 10 * MIN }),
  orderEmail: (email: string): Limit => ({ key: `checkout:email:${email}`, max: 10, windowMs: 10 * MIN }),
  paymentIp: (ip: string): Limit => ({ key: `payment:ip:${ip}`, max: 30, windowMs: 10 * MIN }),
  trackIp: (ip: string): Limit => ({ key: `track:ip:${ip}`, max: 10, windowMs: 15 * MIN }),
  trackOrder: (orderNumber: string): Limit => ({ key: `track:order:${orderNumber}`, max: 5, windowMs: 15 * MIN }),
  contactIp: (ip: string): Limit => ({ key: `contact:ip:${ip}`, max: 5, windowMs: HOUR }),
  contactEmail: (email: string): Limit => ({ key: `contact:email:${email}`, max: 3, windowMs: HOUR }),
  newsletterIp: (ip: string): Limit => ({ key: `newsletter:ip:${ip}`, max: 10, windowMs: HOUR }),
};

export class RateLimitError extends Error {
  constructor(public retryAfterSeconds: number) {
    super('Too many attempts. Please try again later.');
    this.name = 'RateLimitError';
  }
}

/**
 * Counts one attempt against a fixed window, atomically in Postgres
 * (works across server instances, no Redis needed).
 */
async function hit(limit: Limit) {
  const seconds = Math.ceil(limit.windowMs / 1000);
  const rows = await db.$queryRaw<{ count: number; windowStart: Date }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart", "createdAt", "updatedAt")
    VALUES (${limit.key}, 1, now(), now(), now())
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."windowStart" <= now() - make_interval(secs => ${seconds})
                     THEN 1 ELSE "RateLimit"."count" + 1 END,
      "windowStart" = CASE WHEN "RateLimit"."windowStart" <= now() - make_interval(secs => ${seconds})
                     THEN now() ELSE "RateLimit"."windowStart" END,
      "updatedAt" = now()
    RETURNING "count", "windowStart"`;
  const row = rows[0]!;
  const retryAfter = Math.max(1, Math.ceil((row.windowStart.getTime() + limit.windowMs - Date.now()) / 1000));
  return { allowed: row.count <= limit.max, retryAfter };
}

/** Counts an attempt against every limit; throws RateLimitError if any is exceeded. */
export async function enforceLimits(...limits: Limit[]) {
  const results = await Promise.all(limits.map(hit));
  const blocked = results.filter((r) => !r.allowed);
  if (blocked.length) throw new RateLimitError(Math.max(...blocked.map((r) => r.retryAfter)));
}

export async function resetLimit(limit: Limit) {
  await db.rateLimit.deleteMany({ where: { key: limit.key } });
}

/** Client IP. On Vercel and most hosts the platform sets x-forwarded-for; the first entry is the client. */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || headers.get('x-real-ip')?.trim() || 'unknown';
}
