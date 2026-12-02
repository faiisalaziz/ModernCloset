import type { Metadata } from 'next';
import { requirePermission } from '@/server/auth/session';
import { PageHeader } from '../PageHeader';
import { UiKitDemo } from './UiKitDemo';

export const metadata: Metadata = { title: 'UI kit' };

// Live preview of the reusable admin components (for building and checking new pages).
export default async function UiKitPage() {
  await requirePermission('admin.access', { redirect: true });
  return (
    <>
      <PageHeader title="UI kit" description="The reusable admin components, live. Nothing here changes any data." />
      <UiKitDemo />
    </>
  );
}
