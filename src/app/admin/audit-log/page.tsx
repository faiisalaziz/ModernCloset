import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, type Column, type SearchParams } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import { Button, TextField } from '@/components/admin/Fields';
import { parseAuditQuery, queryAuditLog } from '@/server/audit';
import { requirePermission } from '@/server/auth/session';
import styles from '../admin.module.css';
import { PageHeader } from '../PageHeader';

export const metadata: Metadata = { title: 'Audit log' };

type Row = Awaited<ReturnType<typeof queryAuditLog>>['rows'][number];

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

function toDateInput(d?: Date) {
  return d ? d.toISOString().slice(0, 10) : '';
}

/** Fields whose value differs between before and after. */
function changedFields(before: unknown, after: unknown) {
  const b = (before && typeof before === 'object' ? before : {}) as Record<string, unknown>;
  const a = (after && typeof after === 'object' ? after : {}) as Record<string, unknown>;
  return [...new Set([...Object.keys(b), ...Object.keys(a)])]
    .filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]))
    .map((k) => ({ key: k, from: b[k], to: a[k] }));
}

const short = (v: unknown) => {
  const s = v === undefined ? '—' : JSON.stringify(v);
  return s.length > 40 ? `${s.slice(0, 40)}…` : s;
};

const columns: Column<Row>[] = [
  { key: 'createdAt', header: 'When', sortable: true, render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{when.format(r.createdAt)}</span> },
  {
    key: 'actor',
    header: 'Who',
    render: (r) => (r.actor ? <span title={r.actor.email}>{r.actor.name || r.actor.email}</span> : <span className={styles.muted}>System</span>),
  },
  { key: 'action', header: 'Action', sortable: true, render: (r) => <span className={styles.badge}>{r.action}</span> },
  { key: 'entity', header: 'Entity', sortable: true, render: (r) => r.entity },
  { key: 'entityId', header: 'Record', render: (r) => <span className={styles.mono}>{r.entityId}</span> },
  {
    key: 'changes',
    header: 'Changes',
    render: (r) => {
      const changes = changedFields(r.before, r.after);
      if (!r.before && !r.after) return <span className={styles.muted}>—</span>;
      return (
        <details className={styles.changes}>
          <summary>{changes.length ? `${changes.length} field${changes.length === 1 ? '' : 's'}` : 'Details'}</summary>
          {changes.length > 0 && (
            <ul>
              {changes.slice(0, 8).map((c) => (
                <li key={c.key}>
                  <b>{c.key}</b>: {short(c.from)} → {short(c.to)}
                </li>
              ))}
            </ul>
          )}
          <pre>{JSON.stringify({ before: r.before, after: r.after }, null, 2)}</pre>
        </details>
      );
    },
  },
  { key: 'ip', header: 'IP', render: (r) => <span className={styles.mono}>{r.ip ?? '—'}</span> },
];

export default async function AuditLogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('audit.view', { redirect: true });
  const raw = await searchParams;
  const query = parseAuditQuery(raw);
  const { rows, total } = await queryAuditLog(query);

  const params: SearchParams = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const filtered = Boolean(query.q || query.action || query.entity || query.entityId || query.actor || query.from || query.to);

  return (
    <>
      <PageHeader title="Audit log" description="Every admin change: who did what, when, and what changed." />

      <form className={styles.filters} method="get" aria-label="Filter the audit log">
        <TextField name="action" label="Action" placeholder="e.g. product.update" defaultValue={query.action} />
        <TextField name="entity" label="Entity" placeholder="e.g. Product" defaultValue={query.entity} />
        <TextField name="entityId" label="Record ID" defaultValue={query.entityId} />
        <TextField name="actor" label="Who (email)" defaultValue={query.actor} />
        <TextField name="from" label="From" type="date" defaultValue={toDateInput(query.from)} />
        <TextField name="to" label="To" type="date" defaultValue={toDateInput(query.to)} />
        {query.q && <input type="hidden" name="q" value={query.q} />}
        <div className={styles.filterActions}>
          <Button type="submit">Apply</Button>
          {filtered && <Link href="/admin/audit-log">Clear</Link>}
        </div>
      </form>

      <DataTable
        caption="Audit log entries"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={total}
        page={query.page}
        pageSize={query.pageSize}
        sort={query.sort}
        dir={query.dir}
        basePath="/admin/audit-log"
        params={params}
        searchPlaceholder="Search action, entity or record ID"
        empty={
          <EmptyState
            title={filtered ? 'No matching entries' : 'Nothing logged yet'}
            description={filtered ? 'Try removing a filter.' : 'Admin changes will appear here as they happen.'}
          />
        }
      />
    </>
  );
}
