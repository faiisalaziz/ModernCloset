import type { Metadata } from 'next';
import { DataTable, type Column } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import { requirePermission } from '@/server/auth/session';
import { listSignups, SIGNUPS_PAGE_SIZE } from '@/server/content/contact';
import { PageHeader } from '../PageHeader';
import { RemoveSignupButton } from '../messages/MessageButtons';

export const metadata: Metadata = { title: 'Newsletter' };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
type Row = Awaited<ReturnType<typeof listSignups>>['rows'][number];

export default async function NewsletterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('customers.export', { redirect: true });
  const raw = await searchParams;
  const p = Array.isArray(raw.page) ? raw.page[0] : raw.page;
  const page = Math.max(1, Math.min(10_000, Number(p) || 1));
  const { rows, total } = await listSignups(page);

  const columns: Column<Row>[] = [
    { key: 'email', header: 'Email', render: (r) => r.email },
    { key: 'consentAt', header: 'Signed up', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{when.format(r.consentAt)}</span> },
    { key: 'source', header: 'Where', render: (r) => r.source },
    { key: 'actions', header: '', render: (r) => <RemoveSignupButton id={r.id} /> },
  ];

  return (
    <>
      <PageHeader
        title="Newsletter"
        description="People who asked for news of drops, with the time they agreed. Nothing is emailed to them yet. Any future mailing must include an unsubscribe link. Remove someone here when they ask."
        actions={
          total > 0 ? (
            <a className="btn" href="/api/admin/newsletter/export">
              Export CSV
            </a>
          ) : undefined
        }
      />
      <DataTable
        caption="Newsletter sign-ups"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={total}
        page={page}
        pageSize={SIGNUPS_PAGE_SIZE}
        basePath="/admin/newsletter"
        params={{ page: String(page) }}
        empty={<EmptyState title="No sign-ups yet" description="The “Join the list” form on the homepage adds people here." />}
      />
    </>
  );
}
