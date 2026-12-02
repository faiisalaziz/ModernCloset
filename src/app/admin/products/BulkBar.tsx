'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useRef } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { bulkStatusAction, type BulkState } from './actions';
import styles from './products.module.css';

const boxes = () => [...document.querySelectorAll<HTMLInputElement>('input[form="bulk-form"][name="ids"]')];

/** Ticks or clears every product checkbox on the page. */
export function SelectAll() {
  return (
    <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
      <input
        id="bulk-select-all"
        type="checkbox"
        onChange={(e) => {
          for (const b of boxes()) b.checked = e.target.checked;
        }}
      />
      Select all on this page
    </label>
  );
}

/** Publish / unpublish / archive the ticked products. The table's checkboxes belong to this form. */
export function BulkBar() {
  const [state, action, pending] = useActionState<BulkState, FormData>(bulkStatusAction, {});
  const toast = useToast();
  const router = useRouter();
  const archiveButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!state.at || !state.message) return;
    toast.show(state.message, state.ok ? 'success' : 'error');
    for (const b of boxes()) b.checked = false;
    const selectAll = document.getElementById('bulk-select-all') as HTMLInputElement | null;
    if (selectAll) selectAll.checked = false;
    router.refresh();
  }, [state, toast, router]);

  return (
    <>
      <form id="bulk-form" action={action} className={styles.bulk} style={{ margin: 0 }}>
        <span style={{ fontSize: 13, color: 'var(--mute)' }}>With selected:</span>
        <Button type="submit" name="op" value="publish" variant="secondary" disabled={pending}>
          Publish
        </Button>
        <Button type="submit" name="op" value="unpublish" variant="secondary" disabled={pending}>
          Unpublish
        </Button>
        <button ref={archiveButton} type="submit" name="op" value="archive" hidden aria-hidden="true" tabIndex={-1} />
        <ConfirmDialog
          title="Archive the selected products?"
          description="They disappear from the store. Past orders keep their own copy, and you can unarchive them later."
          confirmLabel="Archive"
          tone="danger"
          onConfirm={() => {
            if (!boxes().some((b) => b.checked)) throw new Error('Select at least one product first.');
            archiveButton.current?.form?.requestSubmit(archiveButton.current);
          }}
          trigger={(open) => (
            <Button type="button" variant="secondary" onClick={open} disabled={pending}>
              Archive
            </Button>
          )}
        />
      </form>
      {state.failed && state.failed.length > 0 && (
        <div className={styles.bulkFailed} role="alert" style={{ flexBasis: '100%' }}>
          <b>Not published:</b>
          <ul>
            {state.failed.map((f) => (
              <li key={f.name}>
                {f.name}: {f.problems.join(' ')}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
