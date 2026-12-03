import Link from 'next/link';
import type { HomeContent } from '@/server/content/content';

/** The thin bar above the header (only when an announcement is live; edited in Admin › Homepage). */
export function AnnouncementBar({ announcement }: { announcement: HomeContent['announcement'] }) {
  if (!announcement) return null;
  const { text, linkUrl } = announcement;
  return (
    <div className="announce" role="region" aria-label="Announcement">
      {linkUrl ? (
        linkUrl.startsWith('/') ? (
          <Link href={linkUrl}>{text}</Link>
        ) : (
          <a href={linkUrl} rel="noopener noreferrer">
            {text}
          </a>
        )
      ) : (
        <span>{text}</span>
      )}
    </div>
  );
}
