import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, hrefWith, type Column, type SearchParams } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import { Button } from '@/components/admin/Fields';
import type { EmailStatus, Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { requirePermission } from '@/server/auth/session';
import { TEMPLATE_NAMES, TEMPLATES } from '@/server/email/templates';
import adminStyles from '../admin.module.css';
import inv from '../inventory/inventory.module.css';
import { PageHeader } from '../PageHeader';
import { retryEmailAction } from './actions';

export const metadata: Metadata = { title: 'Emails' };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const PAGE = 50;
const STATUSES: EmailStatus[] = ['QUEUED', 'SENDING', 'SENT', 'FAILED'];

async function load(status: EmailStatus | undefined, q: string | undefined, page: number) {
  const where: Prisma.EmailLogWhereInput = {
    ...(status ? { status } : {}),
    ...(q ? { OR: [{ recipient: { contains: q.toLowerCase() } }, { eventKey: { contains: q } }, { subject: { contains: q, mode: 'insensitive' } }] } : {}),
  };
  const [rows, total, counts] = await Promise.all([
    db.emailLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * PAGE,
      take: PAGE,
      select: { id: true, template: true, recipient: true, subject: true, status: true, attempts: true, lastError: true, nextAttemptAt: true, sentAt: true, createdAt: true, eventKey: true },
    }),
    db.emailLog.count({ where }),
    db.emailLog.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  return { rows, total, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Partial<Record<EmailStatus, number>> };
}
type Row = Awaited<ReturnType<typeof load>>['rows'][number];

const label = (t: string) => (t in TEMPLATES ? TEMPLATES[t as keyof typeof TEMPLATES].label : t);

export default async function EmailsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('emails.manage', { redirect: true });
  const raw = await searchParams;
  const one = (k: string) => (Array.isArray(raw[k]) ? raw[k]![0] : (raw[k] as string | undefined));
  const status = STATUSES.find((s) => s === one('status'));
  const q = one('q')?.trim().slice(0, 100) || undefined;
  const page = Math.max(1, Math.min(10_000, Number(one('page')) || 1));
  const { rows, total, counts } = await load(status, q, page);
  const params: SearchParams = { status, q, page: String(page) };
  const provider = process.env.EMAIL_PROVIDER === 'resend' && process.env.RESEND_API_KEY && process.env.EMAIL_FROM ? 'Resend' : 'the server log (development)';
  const dev = process.env.NODE_ENV !== 'production';

  const columns: Column<Row>[] = [
    { key: 'createdAt', header: 'Queued', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{when.format(r.createdAt)}</span> },
    {
      key: 'email',
      header: 'Email',
      render: (r) => (
        <span>
          <b>{label(r.template)}</b>
          <small className={inv.sub}>{r.subject}</small>
        </span>
      ),
    },
    { key: 'recipient', header: 'To', render: (r) => <span className={inv.mono}>{r.recipient}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span>
          <span className={`${inv.pill} ${r.status === 'SENT' ? inv.pillOk : r.status === 'FAILED' ? inv.pillOut : inv.pillLow}`}>{r.status.toLowerCase()}</span>
          <small className={inv.sub}>
            {r.status === 'SENT' && r.sentAt ? when.format(r.sentAt) : r.status === 'QUEUED' && r.attempts ? `retry ${when.format(r.nextAttemptAt)}` : ''}
            {r.attempts ? ` · ${r.attempts} attempt${r.attempts === 1 ? '' : 's'}` : ''}
          </small>
          {r.lastError && r.status !== 'SENT' && <small className={inv.sub}>{r.lastError}</small>}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (r) =>
        r.status === 'FAILED' ? (
          <form action={retryEmailAction}>
            <input type="hidden" name="id" value={r.id} />
            <Button type="submit" variant="secondary">
              Retry
            </Button>
          </form>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader title="Emails" description={`Every transactional email, its delivery status and retries. Sending through ${provider}.`} />
      <nav className={inv.tabs} aria-label="Status">
        <Link href={hrefWith('/admin/emails', { q }, {})} aria-current={!status ? 'page' : undefined}>
          All
        </Link>
        {STATUSES.map((s) => (
          <Link key={s} href={hrefWith('/admin/emails', { q }, { status: s })} aria-current={status === s ? 'page' : undefined}>
            {s.toLowerCase()} <span>{counts[s] ?? 0}</span>
          </Link>
        ))}
      </nav>
      <DataTable
        caption="Emails"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={total}
        page={page}
        pageSize={PAGE}
        basePath="/admin/emails"
        params={params}
        searchPlaceholder="Recipient, order number or subject"
        empty={<EmptyState title="No emails" description="Emails appear here as soon as something sends one (sign-ups, orders, refunds…)." />}
      />

      <section className={inv.panel} style={{ marginTop: 20 }} aria-labelledby="e-templates">
        <h2 id="e-templates">Templates</h2>
        {dev ? (
          <ul className={adminStyles.row} style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {TEMPLATE_NAMES.map((t) => (
              <li key={t}>
                <a href={`/api/admin/emails/preview/${t}`} target="_blank" rel="noreferrer" className={inv.linkButton}>
                  {TEMPLATES[t].label}
                </a>{' '}
                <a href={`/api/admin/emails/preview/${t}?format=text`} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: 'var(--mute)' }}>
                  (text)
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className={inv.hint}>Template previews with sample data are available in development only.</p>
        )}
      </section>
    </>
  );
}
