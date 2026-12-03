// Homepage content rules (pure, unit-tested): what is live right now, and which links are allowed.

export type Scheduled = { isActive: boolean; sortOrder: number; startsAt: Date | null; endsAt: Date | null; createdAt?: Date };

/** Switched on, and inside its dates (start included, end excluded). */
export function isLive(item: Scheduled, now: Date): boolean {
  return item.isActive && (!item.startsAt || item.startsAt <= now) && (!item.endsAt || now < item.endsAt);
}

/** Live items in display order (sortOrder, then oldest first). */
export function liveItems<T extends Scheduled>(items: T[], now: Date): T[] {
  return items
    .filter((i) => isLive(i, now))
    .sort((a, b) => a.sortOrder - b.sortOrder || (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0));
}

/**
 * Links on the homepage: a page on this site ("/shop/jackets", not "//evil.example") or an https address.
 * Never javascript:, data: or http:. The database has the same rule as a CHECK.
 */
export function isSafeLink(url: string): boolean {
  if (url === '/') return true;
  if (/^\/[^/\\]/.test(url)) return !/[\s<>"]/.test(url);
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !!u.hostname;
  } catch {
    return false;
  }
}

/** "{freeShippingFrom}" in announcement text → "₹1,499" (or removed when shipping is never free). */
export function fillAnnouncement(text: string, freeShippingFrom: string | null): string {
  return text.replace(/\{freeShippingFrom\}/g, freeShippingFrom ?? '').replace(/\s{2,}/g, ' ').trim();
}
