// Staging password (HTTP Basic auth), checked in src/proxy.ts. Active only when STAGING_PASSWORD is set
// (staging); production and local never set it. Free alternative to Vercel's paid Password Protection.
//
// Machines with their own secrets skip it: Razorpay webhooks (signature), scheduled jobs (CRON_SECRET) and
// the uptime monitor's health check. Any user name works; only the password is checked.

export const STAGING_EXEMPT = [/^\/api\/webhooks\//, /^\/api\/cron\//, /^\/api\/health$/];

/** Constant-time string compare (works in every runtime, no node:crypto needed). */
export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** null = let the request through; a Response = ask for the password. */
export function stagingGate(pathname: string, authorization: string | null, password: string | undefined): Response | null {
  if (!password) return null;
  if (STAGING_EXEMPT.some((r) => r.test(pathname))) return null;
  const given = authorization?.startsWith('Basic ') ? decodeBasicPassword(authorization.slice(6)) : null;
  if (given !== null && safeEqual(given, password)) return null;
  return new Response('Staging site: password required.', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Modern Closet staging", charset="UTF-8"', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}

function decodeBasicPassword(b64: string): string | null {
  try {
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    const i = decoded.indexOf(':');
    return i === -1 ? null : decoded.slice(i + 1);
  } catch {
    return null;
  }
}
