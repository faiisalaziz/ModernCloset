import type { Metadata } from 'next';
import Link from 'next/link';
import { isLive } from '@/lib/content/schedule';
import { requirePermission } from '@/server/auth/session';
import { BUILT_IN_PHOTOS, listContent } from '@/server/content/content';
import { toIstInput } from '@/server/coupons/admin';
import { PageHeader } from '../PageHeader';
import styles from '../coupons/coupons.module.css';
import { ContentForm, type ContentValues } from './ContentForm';

export const metadata: Metadata = { title: 'Homepage' };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
type Row = { id: string; isActive: boolean; sortOrder: number; startsAt: Date | null; endsAt: Date | null };

function state(r: Row, now: Date) {
  if (isLive(r, now)) return <span className={`${styles.pill} ${styles.pill_active}`}>live</span>;
  if (!r.isActive) return <span className={`${styles.pill} ${styles.pill_paused}`}>off</span>;
  if (r.startsAt && r.startsAt > now) return <span className={`${styles.pill} ${styles.pill_scheduled}`}>from {when.format(r.startsAt)}</span>;
  return <span className={`${styles.pill} ${styles.pill_expired}`}>ended</span>;
}

function base(r: Row): ContentValues {
  return { isActive: r.isActive, sortOrder: String(r.sortOrder), startsAt: toIstInput(r.startsAt), endsAt: toIstInput(r.endsAt) };
}
const str = (v: string | null) => v ?? '';

export default async function ContentPage() {
  await requirePermission('content.manage', { redirect: true });
  const { announcements, banners, collections } = await listContent();
  const now = new Date();
  const liveTiles = collections.filter((c) => isLive(c, now)).length;

  return (
    <>
      <PageHeader
        title="Homepage"
        description="The announcement bar, the hero’s words and the collection tiles. With nothing live, the homepage shows its built-in content. Changes appear within a minute."
        actions={
          <Link href="/" className="btn" target="_blank">
            View homepage
          </Link>
        }
      />
      <div className={styles.form} style={{ maxWidth: 1000 }}>
        <section className={styles.panel}>
          <h2>Announcement bar</h2>
          <p className={styles.hint}>A thin bar above the header on every shop page. The first live one shows.</p>
          {announcements.map((a) => (
            <details key={a.id} className={styles.panel} style={{ padding: 14 }}>
              <summary style={{ cursor: 'pointer' }}>
                {state(a, now)} {a.text}
              </summary>
              <ContentForm kind="announcement" id={a.id} values={{ ...base(a), text: a.text, linkUrl: str(a.linkUrl) }} />
            </details>
          ))}
          <details>
            <summary style={{ cursor: 'pointer', textDecoration: 'underline' }}>+ Add an announcement</summary>
            <ContentForm kind="announcement" values={{ isActive: true, text: 'Free shipping on orders above {freeShippingFrom}', linkUrl: '/shop' }} />
          </details>
        </section>

        <section className={styles.panel}>
          <h2>Hero text</h2>
          <p className={styles.hint}>Changes the words and button of the homepage hero. The colour-changing puffer always stays. The first live one shows.</p>
          {banners.map((b) => (
            <details key={b.id} className={styles.panel} style={{ padding: 14 }}>
              <summary style={{ cursor: 'pointer' }}>
                {state(b, now)} {b.heading1} {b.heading2}
              </summary>
              <ContentForm kind="hero" id={b.id} values={{ ...base(b), eyebrow: str(b.eyebrow), heading1: b.heading1, heading2: str(b.heading2), lede: str(b.lede), ctaLabel: b.ctaLabel, ctaUrl: b.ctaUrl }} />
            </details>
          ))}
          <details>
            <summary style={{ cursor: 'pointer', textDecoration: 'underline' }}>+ Add hero text</summary>
            <ContentForm kind="hero" values={{ isActive: true, heading1: 'Modern', heading2: 'Closet.', ctaLabel: 'Explore the collection', ctaUrl: '/shop' }} />
          </details>
        </section>

        <section className={styles.panel}>
          <h2>Collection tiles</h2>
          <p className={styles.hint}>
            The four tiles of “The collection”. Up to four live ones show, in order ({liveTiles} live now{liveTiles === 0 ? ': the built-in tiles show' : ''}).
          </p>
          {collections.map((c) => (
            <details key={c.id} className={styles.panel} style={{ padding: 14 }}>
              <summary style={{ cursor: 'pointer' }}>
                {state(c, now)} {c.title} → {c.linkUrl}
              </summary>
              <ContentForm
                kind="collection"
                id={c.id}
                photos={BUILT_IN_PHOTOS}
                values={{ ...base(c), title: c.title, linkUrl: c.linkUrl, imageUrl: str(c.imageUrl), imagePublicId: str(c.imagePublicId), imageAlt: str(c.imageAlt), usePuffer: c.usePuffer, tone: c.tone }}
              />
            </details>
          ))}
          <details>
            <summary style={{ cursor: 'pointer', textDecoration: 'underline' }}>+ Add a tile</summary>
            <ContentForm kind="collection" photos={BUILT_IN_PHOTOS} values={{ isActive: true, tone: 'SAND', linkUrl: '/shop/' }} />
          </details>
        </section>
      </div>
    </>
  );
}
