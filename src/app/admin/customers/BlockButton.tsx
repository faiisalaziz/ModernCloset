'use client';

import { useId, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { setBlockedAction } from './actions';

/** Block or unblock an account, with a reason that goes into the audit log. */
export function BlockButton({ userId, email, blocked, isSelf }: { userId: string; email: string; blocked: boolean; isSelf: boolean }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const id = useId();
  if (isSelf && !blocked) return null;

  return (
    <ConfirmDialog
      title={blocked ? `Unblock ${email}?` : `Block ${email}?`}
      description={
        <>
          <p style={{ marginTop: 0 }}>
            {blocked
              ? 'They will be able to log in and order again.'
              : 'They are logged out everywhere at once and can’t log in or place orders, not even as a guest with this email. Their orders and invoices stay as they are.'}
          </p>
          <label htmlFor={id} style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>
            Reason (kept in the audit log)
          </label>
          <textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300} style={{ width: '100%', font: 'inherit', padding: 8, borderRadius: 8 }} />
        </>
      }
      confirmLabel={blocked ? 'Unblock' : 'Block account'}
      tone={blocked ? 'default' : 'danger'}
      onConfirm={async () => {
        const r = await setBlockedAction(userId, !blocked, reason);
        if (!r.ok) throw new Error(r.message);
        setReason('');
        toast.show(r.message);
      }}
      trigger={(open) => (
        <Button type="button" variant={blocked ? 'secondary' : 'danger'} onClick={open}>
          {blocked ? 'Unblock' : 'Block'}
        </Button>
      )}
    />
  );
}
