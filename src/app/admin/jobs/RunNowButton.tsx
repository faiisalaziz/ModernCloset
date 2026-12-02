'use client';

import { useActionState, useEffect } from 'react';
import { Button } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { runJobNowAction, type RunNowState } from './actions';

export function RunNowButton({ job, label }: { job: string; label: string }) {
  const [state, action, pending] = useActionState<RunNowState, FormData>(runJobNowAction, {});
  const toast = useToast();
  useEffect(() => {
    if (state.at && state.message) toast.show(`${label}: ${state.message}`, state.ok ? 'success' : 'error');
  }, [state, toast, label]);
  return (
    <form action={action}>
      <input type="hidden" name="job" value={job} />
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? 'Running…' : 'Run now'}
      </Button>
    </form>
  );
}
