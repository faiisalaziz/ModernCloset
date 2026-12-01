import { STAFF_ROLES, requireRole, withApiAuth } from '@/server/auth/session';

// Sample protected API route: STAFF or ADMIN only.
// The proxy also guards /api/admin/*, but every route must check for itself.
export const GET = withApiAuth(async () => {
  const user = await requireRole(STAFF_ROLES);
  return Response.json({ ok: true, role: user.role });
});
