import type { Metadata } from 'next';
import { requirePermission } from '@/server/auth/session';
import { listColors } from '@/server/catalog/colors';
import { PageHeader } from '../PageHeader';
import { ColorManager } from './ColorManager';

export const metadata: Metadata = { title: 'Colours' };

export default async function ColorsPage() {
  await requirePermission('categories.manage', { redirect: true });
  const colors = await listColors();
  const items = colors.map((c) => ({ id: c.id, name: c.name, hex: c.hex, variants: c._count.variants, images: c._count.images }));

  return (
    <>
      <PageHeader title="Colours" description="The palette products choose from. A colour used by any variant can’t be deleted." />
      <ColorManager key={JSON.stringify(items)} initial={items} />
    </>
  );
}
