import { NextResponse, type NextRequest } from 'next/server';
import { handleRazorpayWebhook } from '@/server/payments/webhook';

// Razorpay → us. The signature is checked against the RAW body, so it's read as text and only
// parsed after it verifies. Bad signature: 400. Already-processed event: 200, nothing done.

const MAX_BODY = 256 * 1024;

export async function POST(request: NextRequest) {
  // Refuse oversized bodies before reading them into memory (the check below covers a missing header).
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return NextResponse.json({ ok: false }, { status: 413 });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ ok: false }, { status: 413 });
  const r = await handleRazorpayWebhook(raw, request.headers.get('x-razorpay-signature'), request.headers.get('x-razorpay-event-id'));
  return NextResponse.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
}
