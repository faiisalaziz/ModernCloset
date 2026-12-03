import type { NextRequest } from 'next/server';
import { toCsv } from '@/lib/csv';
import { parseDayRange } from '@/lib/ist';
import { requirePermission, withApiAuth } from '@/server/auth/session';
import { REPORTS, reportCsv, type ReportKey } from '@/server/reports/csv';

// GET /api/admin/reports/<sales|products|categories|gst|refunds|stock>/export?from=yyyy-mm-dd&to=yyyy-mm-dd
// ADMIN only (reports.view). Dates are India days.
export const GET = withApiAuth(async (req: NextRequest, ctx: { params: Promise<{ report: string }> }) => {
  await requirePermission('reports.view');
  const { report } = await ctx.params;
  if (!(REPORTS as readonly string[]).includes(report)) return Response.json({ error: 'Unknown report.' }, { status: 404 });
  const sp = req.nextUrl.searchParams;
  const range = parseDayRange({ from: sp.get('from'), to: sp.get('to') });
  const { filename, rows } = await reportCsv(report as ReportKey, range);
  return new Response(`﻿${toCsv(rows)}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
