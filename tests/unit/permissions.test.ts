import { describe, expect, it } from 'vitest';
import { PERMISSIONS, can, type Permission } from '../../src/lib/permissions';
import { ADMIN_NAV } from '../../src/app/admin/nav';

const STAFF_ALLOWED: Permission[] = [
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
const STAFF_DENIED: Permission[] = ['settings.manage', 'coupons.manage', 'customers.export', 'customers.block', 'staff.manage', 'refunds.issue', 'audit.view', 'jobs.manage', 'reports.view', 'emails.manage', 'content.manage'];

describe('permissions', () => {
  it('ADMIN can do everything', () => {
    for (const p of PERMISSIONS) expect(can({ role: 'ADMIN' }, p)).toBe(true);
  });

  it.each(STAFF_ALLOWED)('STAFF can %s', (p) => expect(can({ role: 'STAFF' }, p)).toBe(true));
  it.each(STAFF_DENIED)('STAFF cannot %s', (p) => expect(can({ role: 'STAFF' }, p)).toBe(false));

  it('every permission is decided for STAFF (nothing forgotten)', () => {
    expect([...STAFF_ALLOWED, ...STAFF_DENIED].sort()).toEqual([...PERMISSIONS].sort());
  });

  it('CUSTOMER and logged-out users can do nothing', () => {
    for (const p of PERMISSIONS) {
      expect(can({ role: 'CUSTOMER' }, p)).toBe(false);
      expect(can(null, p)).toBe(false);
      expect(can(undefined, p)).toBe(false);
    }
  });

  it('staff see only their menu items', () => {
    const staffMenu = ADMIN_NAV.filter((i) => can({ role: 'STAFF' }, i.permission)).map((i) => i.label);
    expect(staffMenu).toEqual(['Dashboard', 'Products', 'Categories', 'Colours', 'Size guides', 'Inventory', 'Orders', 'Payment issues', 'Returns', 'Customers', 'Reviews', 'Messages']);
    // Settings, Pincodes, Coupons and the Audit log stay admin-only.
    expect(staffMenu).not.toContain('Pincodes');
    expect(ADMIN_NAV.filter((i) => can({ role: 'ADMIN' }, i.permission))).toHaveLength(ADMIN_NAV.length);
  });
});
