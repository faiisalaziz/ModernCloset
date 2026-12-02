import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { deleteStaleGuestCarts } from '@/server/cart/cleanup';

// Daily job (see vercel.json): delete guest carts older than 30 days.
// Called with "Authorization: Bearer <CRON_SECRET>", which Vercel Cron sends automatically.

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ ok: false }, { status: 401 });
  const deleted = await deleteStaleGuestCarts();
  return NextResponse.json({ ok: true, deleted }, { headers: { 'Cache-Control': 'no-store' } });
}
