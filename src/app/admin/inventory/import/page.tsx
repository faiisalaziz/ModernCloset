import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/server/auth/session';
import { PageHeader } from '../../PageHeader';
import { BulkImport } from './BulkImport';

export const metadata: Metadata = { title: 'Bulk stock update' };

export default async function ImportPage() {
  await requirePermission('inventory.manage', { redirect: true });
  return (
    <>
      <p style={{ margin: '0 0 8px' }}>
        <Link href="/admin/inventory" style={{ fontSize: 14, textDecoration: 'underline' }}>
          ← Inventory
        </Link>
      </p>
      <PageHeader title="Bulk stock update" description="Upload a CSV, check every change, then apply. Nothing is saved until you press Apply, and then either every row is saved or none." />
      <BulkImport />
    </>
  );
}
