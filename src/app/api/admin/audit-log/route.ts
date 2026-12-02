import type { NextRequest } from 'next/server';
import { parseAuditQuery, queryAuditLog } from '@/server/audit';
import { requirePermission, withApiAuth } from '@/server/auth/session';

// GET /api/admin/audit-log?action=&entity=&entityId=&actor=&from=&to=&q=&sort=&dir=&page=&pageSize=
// ADMIN only (audit.view).
export const GET = withApiAuth(async (req: NextRequest) => {
  await requirePermission('audit.view');
  const query = parseAuditQuery(req.nextUrl.searchParams);
  const { rows, total } = await queryAuditLog(query);
  return Response.json({ rows, total, page: query.page, pageSize: query.pageSize });
});
