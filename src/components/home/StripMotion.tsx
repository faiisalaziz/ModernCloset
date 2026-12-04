'use client';

import { useEffect, useRef, type ReactNode } from 'react';

// The small amount of JavaScript behind MarqueeStrip (the movement itself is CSS):
//  - pauses the animation while the strip is off-screen (IntersectionObserver),
//  - touch: a finger on the strip pauses it so it can be swiped, and it glides on again after 2.5 s idle,
//  - keeps a swiped position inside the seamless range so the loop never jumps.
const IDLE_MS = 2500;

export function StripMotion({ className, pauseOnHover, children }: { className?: string; pauseOnHover: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const visible = new IntersectionObserver(([entry]) => {
      el.dataset.offscreen = entry && !entry.isIntersecting ? 'true' : 'false';
    });
    visible.observe(el);

    let idle: ReturnType<typeof setTimeout> | undefined;
    const hold = () => {
      clearTimeout(idle);
      el.dataset.touching = 'true';
    };
    const release = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        // The track is two identical halves: keep the swiped offset within the first half.
        const half = el.scrollWidth / 2;
        if (half > 0 && el.scrollLeft > half - el.clientWidth) el.scrollLeft -= half;
        el.dataset.touching = 'false';
      }, IDLE_MS);
    };
    el.addEventListener('touchstart', hold, { passive: true });
    el.addEventListener('touchend', release, { passive: true });
    el.addEventListener('touchcancel', release, { passive: true });
    return () => {
      visible.disconnect();
      clearTimeout(idle);
      el.removeEventListener('touchstart', hold);
      el.removeEventListener('touchend', release);
      el.removeEventListener('touchcancel', release);
    };
  }, []);

  return (
    <div ref={ref} className={className} data-pause-on-hover={pauseOnHover ? 'true' : 'false'}>
      {children}
    </div>
  );
}
