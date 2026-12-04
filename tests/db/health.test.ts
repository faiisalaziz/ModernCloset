import { describe, expect, it } from 'vitest';

// Uptime monitors call /api/health: 200 with { ok: true } when the database answers, never cached,
// and nothing about the system in the body.
const health = await import('../../src/app/api/health/route');

describe('health endpoint', () => {
  it('answers ok when the database is reachable', async () => {
    const res = await health.GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});
