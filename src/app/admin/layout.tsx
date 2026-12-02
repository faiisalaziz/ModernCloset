import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { logoutAction } from '@/app/(auth)/actions';
import { ToastProvider } from '@/components/admin/Toast';
import { can } from '@/lib/permissions';
import { requirePermission } from '@/server/auth/session';
import { AdminShell } from './AdminShell';
import { ADMIN_NAV } from './nav';

export const metadata: Metadata = {
  title: { default: 'Admin', template: '%s · Admin · Modern Closet' },
  robots: { index: false, follow: false },
};

// Gate 1 of 2: nobody without admin access gets the admin frame at all.
// Gate 2: every page/API/action checks its own permission (layouts don't re-run on navigation).
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requirePermission('admin.access', { redirect: true });
  const items = ADMIN_NAV.filter((item) => can(user, item.permission)).map(({ href, label, icon }) => ({ href, label, icon }));

  return (
    <ToastProvider>
      <AdminShell
        user={{ name: user.name || user.email, email: user.email, role: user.role }}
        items={items}
        logout={
          <form action={logoutAction}>
            <button type="submit" className="admin-logout">
              Log out
            </button>
          </form>
        }
      >
        {children}
      </AdminShell>
    </ToastProvider>
  );
}
