// For admin server actions: check the permission first and turn auth failures into
// a friendly result instead of an error page. Server actions can be called directly,
// so every action must start with this.
import type { Permission } from '@/lib/permissions';
import { AuthRequiredError, ForbiddenError, requirePermission, type CurrentUser } from '@/server/auth/session';

export type Denied = { ok: false; message: string };

export async function guardAction(permission: Permission): Promise<CurrentUser | Denied> {
  try {
    return await requirePermission(permission);
  } catch (e) {
    if (e instanceof AuthRequiredError) return { ok: false, message: 'Your session has ended. Please log in again.' };
    if (e instanceof ForbiddenError) return { ok: false, message: "You don't have access to this." };
    throw e;
  }
}

export const isDenied = (x: CurrentUser | Denied): x is Denied => 'ok' in x;
