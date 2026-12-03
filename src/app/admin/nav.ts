import type { Permission } from '@/lib/permissions';

export type NavIcon =
  | 'dashboard'
  | 'products'
  | 'categories'
  | 'colors'
  | 'sizeGuides'
  | 'pincodes'
  | 'inventory'
  | 'orders'
  | 'returns'
  | 'customers'
  | 'coupons'
  | 'reviews'
  | 'settings'
  | 'audit'
  | 'reports'
  | 'emails'
  | 'content';

export type NavItem = { href: string; label: string; icon: NavIcon; permission: Permission };

// Sidebar order. Each item only shows for users who hold its permission
// (and each page checks the same permission on the server).
export const ADMIN_NAV: NavItem[] = [
  { href: '/admin', label: 'Dashboard', icon: 'dashboard', permission: 'dashboard.view' },
  { href: '/admin/products', label: 'Products', icon: 'products', permission: 'products.manage' },
  { href: '/admin/categories', label: 'Categories', icon: 'categories', permission: 'categories.manage' },
  { href: '/admin/colors', label: 'Colours', icon: 'colors', permission: 'categories.manage' },
  { href: '/admin/size-guides', label: 'Size guides', icon: 'sizeGuides', permission: 'categories.manage' },
  { href: '/admin/inventory', label: 'Inventory', icon: 'inventory', permission: 'inventory.manage' },
  { href: '/admin/orders', label: 'Orders', icon: 'orders', permission: 'orders.manage' },
  { href: '/admin/reports', label: 'Reports', icon: 'reports', permission: 'reports.view' },
  { href: '/admin/payment-issues', label: 'Payment issues', icon: 'orders', permission: 'orders.manage' },
  { href: '/admin/returns', label: 'Returns', icon: 'returns', permission: 'returns.manage' },
  { href: '/admin/customers', label: 'Customers', icon: 'customers', permission: 'customers.view' },
  { href: '/admin/coupons', label: 'Coupons', icon: 'coupons', permission: 'coupons.manage' },
  { href: '/admin/reviews', label: 'Reviews', icon: 'reviews', permission: 'reviews.manage' },
  { href: '/admin/messages', label: 'Messages', icon: 'emails', permission: 'messages.manage' },
  { href: '/admin/content', label: 'Homepage', icon: 'content', permission: 'content.manage' },
  { href: '/admin/stores', label: 'Stores', icon: 'pincodes', permission: 'content.manage' },
  { href: '/admin/newsletter', label: 'Newsletter', icon: 'customers', permission: 'customers.export' },
  { href: '/admin/settings', label: 'Settings', icon: 'settings', permission: 'settings.manage' },
  { href: '/admin/pincodes', label: 'Pincodes', icon: 'pincodes', permission: 'settings.manage' },
  { href: '/admin/audit-log', label: 'Audit log', icon: 'audit', permission: 'audit.view' },
  { href: '/admin/jobs', label: 'Jobs', icon: 'settings', permission: 'jobs.manage' },
  { href: '/admin/emails', label: 'Emails', icon: 'emails', permission: 'emails.manage' },
];
