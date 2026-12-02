'use client';

import { useRouter } from 'next/navigation';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { archiveProductAction, deleteProductAction, duplicateProductAction } from './actions';

/** Duplicate / archive / delete for one product. Delete only shows when it was never ordered. */
export function ProductActions({ productId, name, canDelete, archived }: { productId: string; name: string; canDelete: boolean; archived: boolean }) {
  const toast = useToast();
  const router = useRouter();

  const fail = (r: unknown) => {
    if (r && typeof r === 'object' && 'ok' in r && !r.ok) throw new Error((r as { message?: string }).message ?? 'Something went wrong.');
  };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      <ConfirmDialog
        title="Duplicate this product?"
        description="Creates a draft copy with everything except the slug, SKUs and stock."
        confirmLabel="Duplicate"
        onConfirm={async () => fail(await duplicateProductAction(productId))}
        trigger={(open) => (
          <Button type="button" variant="secondary" onClick={open}>
            Duplicate
          </Button>
        )}
      />
      {!archived && (
        <ConfirmDialog
          title={`Archive “${name}”?`}
          description="It disappears from the store but stays in past orders and reports. You can change the status back later."
          confirmLabel="Archive"
          tone="danger"
          onConfirm={async () => {
            fail(await archiveProductAction(productId));
            toast.show('Product archived.');
            router.refresh();
          }}
          trigger={(open) => (
            <Button type="button" variant="secondary" onClick={open}>
              Archive
            </Button>
          )}
        />
      )}
      {canDelete && (
        <ConfirmDialog
          title={`Delete “${name}” permanently?`}
          description="It has never been ordered, so it can be deleted. Its variants, images and stock history are removed. This can’t be undone; archive it instead if you might need it again."
          confirmLabel="Delete forever"
          tone="danger"
          onConfirm={async () => fail(await deleteProductAction(productId))}
          trigger={(open) => (
            <Button type="button" variant="danger" onClick={open}>
              Delete
            </Button>
          )}
        />
      )}
    </div>
  );
}
