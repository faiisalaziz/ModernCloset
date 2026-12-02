'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useToast } from '@/components/admin/Toast';

const MESSAGES: Record<string, string> = {
  created: 'Draft created. Now add variants and images.',
  duplicated: 'Copy created as a draft. Check the slug and SKUs, then add stock.',
  deleted: 'Product deleted.',
};

/** Shows a one-time toast for ?created=1 / ?duplicated=1 / ?deleted=1, then removes the flag from the URL. */
export function FlashToast({ params, messages = MESSAGES }: { params: Record<string, string | undefined>; messages?: Record<string, string> }) {
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const shown = useRef(false);

  useEffect(() => {
    if (shown.current) return;
    const key = Object.keys(messages).find((k) => params[k]);
    if (!key) return;
    shown.current = true;
    toast.show(messages[key]!);
    const rest = new URLSearchParams(Object.entries(params).filter(([k, v]) => k !== key && v !== undefined) as [string, string][]);
    router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
  }, [params, messages, pathname, router, toast]);

  return null;
}
