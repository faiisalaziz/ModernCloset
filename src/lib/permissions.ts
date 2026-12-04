// Who can do what in the admin portal. One table, used by both the menu (to hide
// links) and the server (to refuse requests). Hiding a link is never the protection;
// the server check is.
import type { Role } from '@/generated/prisma/client';

export const PERMISSIONS = [
  'admin.access', // open /admin at all
  'dashboard.view',
  'products.manage',
  'categories.manage',
  'inventory.manage',
  'orders.manage',
  'returns.manage', // approve / track returns (refunding money is refunds.issue)
  'reviews.manage',
  'customers.view',
  'customers.export', // export customers' personal data
  'customers.block', // block or unblock any account, staff included (ADMIN only)
  'coupons.manage',
  'settings.manage',
  'staff.manage',
  'refunds.issue',
  'audit.view',
  'jobs.manage', // see background jobs and run them now (ADMIN only)
  'emails.manage', // the email log, retrying failed emails, template previews (ADMIN only)
  'content.manage', // homepage announcement bar, hero text, featured collections and the store locator (ADMIN only)
  'messages.manage', // contact-form messages
  'reports.view', // sales, GST, refunds and stock-value reports, and money on the dashboard (ADMIN only)
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const STAFF: readonly Permission[] = [
  'admin.access',
  'dashboard.view',
  'products.manage',
  'categories.manage',
  'inventory.manage',
  'orders.manage',
  'returns.manage',
  'reviews.manage',
  'customers.view',
  'messages.manage',
];

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  ADMIN: new Set(PERMISSIONS), // everything
  STAFF: new Set(STAFF),
  CUSTOMER: new Set(),
};

export function permissionsFor(role: Role): ReadonlySet<Permission> {
  return ROLE_PERMISSIONS[role] ?? new Set();
}

/** True when this user's role grants the permission. Safe with null (logged out). */
export function can(user: { role: Role } | null | undefined, permission: Permission): boolean {
  return !!user && permissionsFor(user.role).has(permission);
}
