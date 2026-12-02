import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/server/auth/session';
import { sameOrigin } from '@/server/cart/http';
import { devPaymentsEnabled, markPaidForDev } from '@/server/orders/dev-payment';

// DEVELOPMENT ONLY. Returns 404 in production. Marks an order PAID so later steps can be tested.

const bodySchema = z.strictObject({ token: z.string().max(100).optional() });

export async function POST(request: NextRequest, { params }: { params: Promise<{ orderNumber: string }> }) {
  if (!devPaymentsEnabled()) return NextResponse.json({ ok: false }, { status: 404 });
  if (!sameOrigin(request)) return NextResponse.json({ ok: false, error: 'Request blocked.' }, { status: 403 });
  const { orderNumber } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'Bad request.' }, { status: 400 });
  const user = await getCurrentUser();
  const r = await markPaidForDev(orderNumber, { userId: user?.id ?? null, token: parsed.data.token ?? null });
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}
