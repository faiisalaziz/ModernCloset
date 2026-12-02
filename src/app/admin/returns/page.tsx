import type { Metadata } from 'next';
import { requirePermission } from '@/server/auth/session';
import { ComingSoon } from '../PageHeader';

export const metadata: Metadata = { title: 'Returns' };

export default async function Page() {
  await requirePermission('returns.manage', { redirect: true });
  return <ComingSoon title="Returns" description="Review and track return requests." />;
}
