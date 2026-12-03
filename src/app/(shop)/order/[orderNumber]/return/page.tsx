import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import styles from '@/components/account/account.module.css';
import { ReturnForm } from '@/components/returns/ReturnForm';
import { getCurrentUser } from '@/server/auth/session';
import { returnOptions } from '@/server/returns/returns';

export const metadata: Metadata = { title: 'Return or exchange', robots: { index: false, follow: false }, referrer: 'no-referrer' };

const day = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long' });

export default async function ReturnPage({ params, searchParams }: { params: Promise<{ orderNumber: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ orderNumber }, sp, user] = await Promise.all([params, searchParams, getCurrentUser()]);
  const token = typeof sp.t === 'string' ? sp.t : null;
  const options = await returnOptions(orderNumber, { userId: user?.id ?? null, token });
  if (!options) notFound();
  const back = user ? `/account/orders/${orderNumber}` : `/order/${orderNumber}${token ? `?t=${encodeURIComponent(token)}` : ''}`;

  return (
    <div className={styles.page} style={{ maxWidth: 820, margin: '0 auto', padding: '32px 16px 64px' }}>
      <p className={styles.hint} style={{ marginBottom: 8 }}>
        <Link href={back}>← Back to order {orderNumber}</Link>
      </p>
      <h1 className={styles.title}>Return or exchange</h1>
      {options.open ? (
        <>
          <p className={styles.hint}>
            Open until {options.deadline ? day.format(new Date(options.deadline.getTime() - 1000)) : ''} ({options.windowDays} days after delivery). Choose the items, tell us why, and pick a refund or a different size.
          </p>
          <ReturnForm options={JSON.parse(JSON.stringify(options))} token={token} backHref={back} />
        </>
      ) : (
        <section className={styles.section}>
          <p style={{ margin: 0 }}>{options.closedReason ?? 'Everything in this order is already in a return request, or is final sale.'}</p>
        </section>
      )}
    </div>
  );
}
