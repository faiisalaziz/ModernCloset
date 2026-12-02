import type { Metadata } from 'next';
import { requirePermission } from '@/server/auth/session';
import { ComingSoon } from '../PageHeader';

export const metadata: Metadata = { title: 'Coupons' };

export default async function Page() {
  await requirePermission('coupons.manage', { redirect: true });
  return <ComingSoon title="Coupons" description="Discount codes and usage limits." />;
}
