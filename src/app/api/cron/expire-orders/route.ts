import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { expireStaleOrders } from '@/server/orders/release';

// Every 15 minutes (vercel.json): cancel unpaid orders whose payment window has passed and give
// their reserved stock back. Called with "Authorization: Bearer <CRON_SECRET>".

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ ok: false }, { status: 401 });
  const released = await expireStaleOrders();
  return NextResponse.json({ ok: true, released }, { headers: { 'Cache-Control': 'no-store' } });
}
