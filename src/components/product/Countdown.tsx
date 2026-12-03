'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

/** Time left until `to`, e.g. { d: 2, h: 4, m: 12, s: 9 }; null once it has passed. */
export function timeLeft(to: Date, now: Date) {
  const ms = to.getTime() - now.getTime();
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  return { d: Math.floor(s / 86_400), h: Math.floor((s % 86_400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * "Drops in 2d 04:12:09". When it reaches zero the page refreshes, and the server (which alone decides
 * whether the product can be bought) shows Add to cart.
 */
export function Countdown({ to, compact = false, className }: { to: string; compact?: boolean; className?: string }) {
  const router = useRouter();
  const target = new Date(to);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const first = setTimeout(() => setNow(new Date()), 0);
    const t = setInterval(() => setNow(new Date()), compact ? 30_000 : 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [compact]);
  const left = now ? timeLeft(target, now) : null;
  useEffect(() => {
    if (now && !left) router.refresh();
  }, [now, left, router]);

  const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(target);
  if (!now) return <span className={className}>Drops {when}</span>; // first render (server and browser agree)
  if (!left) return <span className={className}>Available now</span>;
  return (
    <span className={className} role="timer" aria-label={`Drops ${when}`}>
      {compact ? (left.d > 0 ? `Drops in ${left.d}d ${left.h}h` : `Drops in ${left.h}h ${left.m}m`) : `Drops in ${left.d > 0 ? `${left.d}d ` : ''}${pad(left.h)}:${pad(left.m)}:${pad(left.s)}`}
    </span>
  );
}
