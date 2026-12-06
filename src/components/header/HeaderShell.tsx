'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * The sticky header element. It slides away while you scroll down and comes back as soon as you scroll up.
 * It always stays put when: near the top of the page, keyboard focus is inside it, the pointer is over it, or a
 * panel (bag, filters, menu) has locked the page scroll. In those cases it shows at once without a transition:
 * a transformed header would become the containing block of the fixed bag drawer inside it.
 */
export function HeaderShell({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [hidden, setHidden] = useState(false);
  const [instant, setInstant] = useState(false);

  useEffect(() => {
    let last = window.scrollY;
    let queued = false;
    const locked = () => document.body.style.overflow === 'hidden';
    const update = () => {
      queued = false;
      const el = ref.current;
      const y = window.scrollY;
      const height = el?.offsetHeight ?? 64;
      const pinned = locked() || !!el?.querySelector(':focus-visible') || !!el?.matches(':hover');
      if (pinned) {
        setInstant(true);
        setHidden(false);
      } else if (y <= height || y < last - 4) {
        setInstant(false);
        setHidden(false);
      } else if (y > last + 4) {
        setInstant(false);
        setHidden(true);
      }
      last = y;
    };
    const onScroll = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(update);
    };
    // A panel opening locks the page (body overflow): show the header immediately so the panel can position itself.
    const watch = new MutationObserver(() => {
      if (locked()) {
        setInstant(true);
        setHidden(false);
      }
    });
    watch.observe(document.body, { attributes: true, attributeFilter: ['style'] });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      watch.disconnect();
    };
  }, []);

  // Other sticky bars (the shop's filter bar) move up to the top while the header is away.
  useEffect(() => {
    document.documentElement.toggleAttribute('data-header-hidden', hidden);
  }, [hidden]);

  return (
    <header ref={ref} className={className} data-hidden={hidden} data-instant={instant}>
      {children}
    </header>
  );
}
