import type { Metadata } from 'next';
import { requirePermission } from '@/server/auth/session';
import { ComingSoon } from '../PageHeader';

export const metadata: Metadata = { title: 'Products' };

export default async function Page() {
  await requirePermission('products.manage', { redirect: true });
  return <ComingSoon title="Products" description="Add, edit and publish products and their variants." />;
}
