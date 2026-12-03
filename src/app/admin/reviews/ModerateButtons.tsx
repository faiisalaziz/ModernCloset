'use client';

import { useActionState, useEffect } from 'react';
import { Button } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { moderateReviewAction, type ModerateState } from './actions';

export function ModerateButtons({ id, status }: { id: string; status: 'PENDING' | 'APPROVED' | 'HIDDEN' }) {
  const toast = useToast();
  const [state, action, pending] = useActionState<ModerateState, FormData>(moderateReviewAction, {});
  useEffect(() => {
    if (state.at && state.message) toast.show(state.message, state.ok ? 'success' : 'error');
  }, [state, toast]);
  return (
    <div style={{ display: 'grid', gap: 8, minWidth: 180 }}>
      {status !== 'APPROVED' && (
        <form action={action}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="approve" />
          <Button type="submit" disabled={pending}>
            Approve
          </Button>
        </form>
      )}
      {status !== 'HIDDEN' && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 13, textDecoration: 'underline' }}>Hide…</summary>
          <form action={action} style={{ display: 'grid', gap: 6, marginTop: 6 }}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="action" value="hide" />
            <input name="reason" required maxLength={300} placeholder="Why (staff only)" aria-label="Why it’s hidden" style={{ padding: '6px 8px', border: '1px solid var(--stone)', borderRadius: 8, font: 'inherit', fontSize: 13 }} />
            <Button type="submit" variant="danger" disabled={pending}>
              Hide
            </Button>
          </form>
        </details>
      )}
    </div>
  );
}
