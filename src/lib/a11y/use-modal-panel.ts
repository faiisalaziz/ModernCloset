'use client';

import { useEffect, useSyncExternalStore, type RefObject } from 'react';

// Slide-out panels (bag, filters) behave like modal dialogs for keyboard and screen-reader users:
// focus moves in, Tab and Shift+Tab stay inside, Escape closes, focus returns to the button that
// opened it, and the page behind doesn't scroll. While closed, the panel is `inert` (its links and
// buttons can't be reached with Tab or read out while it's off-screen).

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function useModalPanel({ open, onClose, panel, opener }: { open: boolean; onClose: () => void; panel: RefObject<HTMLElement | null>; opener: RefObject<HTMLElement | null> }) {
  useEffect(() => {
    if (!open) return;
    const el = panel.current;
    const back = opener.current;
    const focusables = () => [...(el?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((x) => x.offsetParent !== null || x === document.activeElement);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !el) return;
      const list = focusables();
      if (!list.length) return;
      const first = list[0]!;
      const last = list[list.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !el.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    focusables()[0]?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      back?.focus();
    };
  }, [open, onClose, panel, opener]);
}

/** True while the media query matches (false on the server). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', notify);
      return () => m.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
