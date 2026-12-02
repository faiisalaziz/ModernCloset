import type { Metadata } from 'next';
import { requirePermission } from '@/server/auth/session';
import { ComingSoon } from '../PageHeader';

export const metadata: Metadata = { title: 'Categories' };

export default async function Page() {
  await requirePermission('categories.manage', { redirect: true });
  return <ComingSoon title="Categories" description="Organise the catalogue into categories." />;
}
