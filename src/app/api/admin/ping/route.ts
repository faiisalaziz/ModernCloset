import { requirePermission, withApiAuth } from '@/server/auth/session';

// Sample protected API route: anyone allowed into the admin portal (STAFF or ADMIN).
// The proxy also guards /api/admin/*, but every route must check for itself.
export const GET = withApiAuth(async () => {
  const user = await requirePermission('admin.access');
  return Response.json({ ok: true, role: user.role });
});
