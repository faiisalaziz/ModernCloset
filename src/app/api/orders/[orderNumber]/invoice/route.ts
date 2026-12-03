import type { NextRequest } from 'next/server';
import { getCurrentUser } from '@/server/auth/session';
import { invoicePdfResponse } from '@/server/invoices/http';
import { findOrderForViewer } from '@/server/orders/access';

// GET /api/orders/<orderNumber>/invoice[?t=<guest token>]
// The customer who owns the order (logged in), or a guest with the order's secret link.
// Anyone else gets the same 404 as for an order that doesn't exist.
export async function GET(req: NextRequest, ctx: { params: Promise<{ orderNumber: string }> }) {
  const { orderNumber } = await ctx.params;
  const user = await getCurrentUser();
  const order = await findOrderForViewer(orderNumber, { userId: user?.id ?? null, token: req.nextUrl.searchParams.get('t') });
  if (!order) return Response.json({ error: 'Order not found.' }, { status: 404 });
  return invoicePdfResponse(order.id);
}
