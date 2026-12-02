import type { Metadata } from 'next';
import { requirePermission } from '@/server/auth/session';
import { ComingSoon } from '../PageHeader';

export const metadata: Metadata = { title: 'Orders' };

export default async function Page() {
  await requirePermission('orders.manage', { redirect: true });
  return <ComingSoon title="Orders" description="Pack, ship and track customer orders." />;
}
