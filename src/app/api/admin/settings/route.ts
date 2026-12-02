import { requirePermission, withApiAuth } from '@/server/auth/session';
import { getSettings } from '@/server/settings';

// GET /api/admin/settings: ADMIN only (settings.manage). Read-only for now;
// editing comes with the Settings page.
export const GET = withApiAuth(async () => {
  await requirePermission('settings.manage');
  return Response.json({ settings: await getSettings() });
});
