import type { Metadata } from 'next';
import { requirePermission } from '@/server/auth/session';
import { ComingSoon } from '../PageHeader';

export const metadata: Metadata = { title: 'Settings' };

export default async function Page() {
  await requirePermission('settings.manage', { redirect: true });
  return <ComingSoon title="Settings" description="GST, shipping, invoices and business details." />;
}
