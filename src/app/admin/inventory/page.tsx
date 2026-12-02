import type { Metadata } from 'next';
import { requirePermission } from '@/server/auth/session';
import { ComingSoon } from '../PageHeader';

export const metadata: Metadata = { title: 'Inventory' };

export default async function Page() {
  await requirePermission('inventory.manage', { redirect: true });
  return <ComingSoon title="Inventory" description="Website stock levels and stock movements." />;
}
