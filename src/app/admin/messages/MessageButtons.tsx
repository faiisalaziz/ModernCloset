'use client';

import { useActionState, useEffect } from 'react';
import { Button } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { removeSignupAction, setHandledAction, type SimpleState } from './actions';

export function HandledButton({ id, handled }: { id: string; handled: boolean }) {
  const toast = useToast();
  const [state, action, pending] = useActionState<SimpleState, FormData>(setHandledAction, {});
  useEffect(() => {
    if (state.at && state.message) toast.show(state.message, state.ok ? 'success' : 'error');
  }, [state, toast]);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="handled" value={handled ? 'false' : 'true'} />
      <Button type="submit" variant={handled ? 'secondary' : 'primary'} disabled={pending}>
        {handled ? 'Move back to new' : 'Mark handled'}
      </Button>
    </form>
  );
}

export function RemoveSignupButton({ id }: { id: string }) {
  const toast = useToast();
  return (
    <ConfirmDialog
      title="Remove this address?"
      description="Use this when someone asks to be taken off the list. It is deleted, not just hidden."
      confirmLabel="Remove"
      tone="danger"
      onConfirm={async () => {
        const r = await removeSignupAction(id);
        if (!r.ok) throw new Error(r.message);
        toast.show(r.message);
      }}
      trigger={(open) => (
        <Button type="button" variant="danger" onClick={open}>
          Remove
        </Button>
      )}
    />
  );
}
