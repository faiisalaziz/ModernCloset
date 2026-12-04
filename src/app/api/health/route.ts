import { db } from '@/lib/db';

// GET /api/health: for uptime monitors. 200 when the app can reach the database, 503 otherwise.
// Says nothing else (no versions, hosts or errors), is never cached, and skips the staging password.
export const dynamic = 'force-dynamic';

const TIMEOUT_MS = 3000;

export async function GET() {
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  try {
    await Promise.race([db.$queryRaw`SELECT 1`, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS))]);
    return Response.json({ ok: true }, { headers });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers });
  }
}

export const HEAD = GET;
