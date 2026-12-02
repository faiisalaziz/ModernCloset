import type { Metadata } from 'next';
import { requirePermission } from '@/server/auth/session';
import { ComingSoon } from '../PageHeader';

export const metadata: Metadata = { title: 'Customers' };

export default async function Page() {
  await requirePermission('customers.view', { redirect: true });
  return <ComingSoon title="Customers" description="Customer accounts and their orders." />;
}
