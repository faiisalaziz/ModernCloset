import { requirePermission, withApiAuth } from '@/server/auth/session';
import { exportSignupsCsv } from '@/server/content/contact';

// GET /api/admin/newsletter/export (customers.export, ADMIN). Personal data: every export is audited.
export const GET = withApiAuth(async () => {
  const user = await requirePermission('customers.export');
  const csv = await exportSignupsCsv(user);
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(`﻿${csv}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="newsletter-${stamp}.csv"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
