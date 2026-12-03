import { db } from '@/lib/db';
import { requirePermission, withApiAuth } from '@/server/auth/session';
import { invoicePdfResponse } from '@/server/invoices/http';
import { ORDER_NUMBER_PATTERN } from '@/server/orders/number';

// GET /api/admin/orders/<orderNumber>/invoice (orders.manage)
export const GET = withApiAuth(async (_req: Request, ctx: { params: Promise<{ orderNumber: string }> }) => {
  await requirePermission('orders.manage');
  const { orderNumber } = await ctx.params;
  const order = ORDER_NUMBER_PATTERN.test(orderNumber) ? await db.order.findUnique({ where: { orderNumber }, select: { id: true } }) : null;
  if (!order) return Response.json({ error: 'Order not found.' }, { status: 404 });
  return invoicePdfResponse(order.id);
});
