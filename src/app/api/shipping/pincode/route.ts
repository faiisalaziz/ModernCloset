import { NextResponse, type NextRequest } from 'next/server';
import { clientIp, enforceLimits, LIMITS, RateLimitError } from '@/server/auth/rate-limit';
import { checkPincode } from '@/server/shipping/pincode-check';

// Public: GET /api/shipping/pincode?code=110001 → serviceable or not, with a delivery window.
// Validated on the server (6 digits, not starting with 0) and rate-limited per IP.

export async function GET(request: NextRequest) {
  try {
    await enforceLimits(LIMITS.pincodeIp(clientIp(request.headers)));
  } catch (e) {
    if (e instanceof RateLimitError) {
      return NextResponse.json({ ok: false, error: 'Too many checks. Please wait a few minutes.' }, { status: 429, headers: { 'Retry-After': String(e.retryAfterSeconds) } });
    }
    throw e;
  }
  const result = await checkPincode(request.nextUrl.searchParams.get('code') ?? '');
  return NextResponse.json(result, { status: result.ok ? 200 : 400, headers: { 'Cache-Control': 'no-store' } });
}
