import type { Metadata } from 'next';
import { requirePermission } from '@/server/auth/session';
import { ComingSoon } from '../PageHeader';

export const metadata: Metadata = { title: 'Reviews' };

export default async function Page() {
  await requirePermission('reviews.manage', { redirect: true });
  return <ComingSoon title="Reviews" description="Approve or hide product reviews." />;
}
