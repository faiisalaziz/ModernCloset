import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, hrefWith, type Column } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import type { ContactStatus } from '@/generated/prisma/client';
import { topicLabel } from '@/lib/contact/rules';
import { requirePermission } from '@/server/auth/session';
import { CONTACT_STATUSES, listMessages, MESSAGE_RETENTION_DAYS, MESSAGES_PAGE_SIZE } from '@/server/content/contact';
import { PageHeader } from '../PageHeader';
import styles from '../orders/orders.module.css';
import { HandledButton } from './MessageButtons';

export const metadata: Metadata = { title: 'Messages' };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
type Row = Awaited<ReturnType<typeof listMessages>>['rows'][number];

export default async function MessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('messages.manage', { redirect: true });
  const raw = await searchParams;
  const one = (k: string) => (Array.isArray(raw[k]) ? raw[k]![0] : (raw[k] as string | undefined));
  const status = (CONTACT_STATUSES.find((s) => s === one('status')) ?? 'NEW') as ContactStatus;
  const page = Math.max(1, Math.min(10_000, Number(one('page')) || 1));
  const { rows, total, counts } = await listMessages(status, page);

  const columns: Column<Row>[] = [
    { key: 'createdAt', header: 'Received', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{when.format(r.createdAt)}</span> },
    {
      key: 'from',
      header: 'From',
      render: (r) => (
        <div style={{ minWidth: 180 }}>
          <b>{r.name}</b>
          <br />
          <a href={`mailto:${r.email}`} style={{ textDecoration: 'underline' }}>
            {r.email}
          </a>
          {r.phone && (
            <>
              <br />
              {r.phone}
            </>
          )}
          {r.user && <small style={{ display: 'block', color: 'var(--mute)' }}>has an account</small>}
        </div>
      ),
    },
    {
      key: 'message',
      header: 'Message',
      render: (r) => (
        <div style={{ maxWidth: 560 }}>
          <b>{topicLabel(r.topic)}</b>
          {r.orderNumber && (
            <>
              {' · '}
              <Link href={`/admin/orders/${encodeURIComponent(r.orderNumber)}`} style={{ textDecoration: 'underline' }}>
                {r.orderNumber}
              </Link>
            </>
          )}
          <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14 }}>{r.message}</p>
          {r.handledAt && (
            <small style={{ display: 'block', color: 'var(--mute)', marginTop: 4 }}>
              Handled {when.format(r.handledAt)}
              {r.handledBy ? ` by ${r.handledBy.name ?? r.handledBy.email}` : ''}
            </small>
          )}
        </div>
      ),
    },
    { key: 'actions', header: '', render: (r) => <HandledButton id={r.id} handled={r.status === 'HANDLED'} /> },
  ];

  return (
    <>
      <PageHeader
        title="Messages"
        description={`From the Contact page. Reply from your own mailbox, then mark the message handled. Handled messages are deleted after ${MESSAGE_RETENTION_DAYS} days.`}
      />
      <nav className={styles.tabs} aria-label="Messages by status">
        {CONTACT_STATUSES.map((s) => (
          <Link key={s} href={hrefWith('/admin/messages', {}, { status: s })} aria-current={status === s ? 'page' : undefined}>
            {s === 'NEW' ? 'New' : 'Handled'} <span>{counts[s] ?? 0}</span>
          </Link>
        ))}
      </nav>
      <DataTable
        caption="Messages"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={total}
        page={page}
        pageSize={MESSAGES_PAGE_SIZE}
        basePath="/admin/messages"
        params={{ status, page: String(page) }}
        empty={<EmptyState title={status === 'NEW' ? 'No new messages' : 'Nothing handled yet'} description="Messages sent through the Contact page appear here." />}
      />
    </>
  );
}
