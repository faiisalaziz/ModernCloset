import type { NextRequest } from 'next/server';
import { requirePermission, withApiAuth } from '@/server/auth/session';
import { exportOrdersCsv, parseOrderListQuery } from '@/server/orders/admin';

// GET /api/admin/orders/export?q=&status=&from=&to= (orders.manage)
// The filtered orders as CSV. Contains customers' contact details, so every export is audited.
export const GET = withApiAuth(async (req: NextRequest) => {
  const user = await requirePermission('orders.manage');
  const query = parseOrderListQuery(Object.fromEntries(req.nextUrl.searchParams));
  const { csv, truncated } = await exportOrdersCsv(query, user);
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(`\uFEFF${csv}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="orders-${stamp}.csv"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(truncated ? { 'X-Export-Truncated': 'true' } : {}),
    },
  });
});
