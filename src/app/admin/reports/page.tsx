import type { Metadata } from 'next';
import Link from 'next/link';
import { hrefWith } from '@/components/admin/DataTable';
import { Button, TextField } from '@/components/admin/Fields';
import type { CsvCell } from '@/lib/csv';
import { addDays, formatYmd, istYmd, parseDayRange } from '@/lib/ist';
import { requirePermission } from '@/server/auth/session';
import { MONEY_COLUMNS, REPORT_LABELS, REPORTS, reportCsv, type ReportKey } from '@/server/reports/csv';
import { salesByDay } from '@/server/reports/reports';
import styles from '../inventory/inventory.module.css';
import { PageHeader } from '../PageHeader';
import { LineChart } from './LineChart';

export const metadata: Metadata = { title: 'Reports' };

const inr2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

const NOTES: Record<ReportKey, string> = {
  sales: 'Sales = paid orders (by the day they were paid, India time). Refunds = refunds Razorpay confirmed (by the day they were processed). Net = sales − refunds.',
  products: 'Lines of paid orders, leaving out orders later cancelled or refunded in full. The rows below the table reconcile to net sales.',
  categories: 'Grouped by each product’s current category. Same rules as “By product”.',
  gst: 'Output GST on every paid order in the period (each has an invoice), by rate. Refunds are shown separately: ask your CA how to report them (credit notes).',
  refunds: 'Refunds Razorpay confirmed in the period, plus any not processed yet.',
  stock: 'Units in stock now (including units held for unpaid orders). Value at cost needs a cost price per variant (Inventory › History).',
};

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('reports.view', { redirect: true });
  const raw = await searchParams;
  const one = (k: string) => (Array.isArray(raw[k]) ? raw[k]![0] : (raw[k] as string | undefined));
  const report: ReportKey = (REPORTS as readonly string[]).includes(one('report') ?? '') ? (one('report') as ReportKey) : 'sales';
  const range = parseDayRange({ from: one('from'), to: one('to') });
  const [{ rows }, days] = await Promise.all([reportCsv(report, range), report === 'sales' ? salesByDay(range) : Promise.resolve(null)]);
  const [header, ...body] = rows;
  const money = new Set(MONEY_COLUMNS[report]);
  const today = istYmd(new Date());
  const base = { report, from: range.from, to: range.to };
  const exportHref = hrefWith(`/api/admin/reports/${report}/export`, { from: range.from, to: range.to }, {});
  const quick = [
    { label: 'Today', from: today, to: today },
    { label: 'Last 7 days', from: addDays(today, -6), to: today },
    { label: 'Last 30 days', from: addDays(today, -29), to: today },
    { label: 'This month', from: `${today.slice(0, 8)}01`, to: today },
  ];

  const cell = (v: CsvCell, i: number) => (typeof v === 'number' && money.has(i) ? inr2.format(v) : (v ?? ''));
  const isTotal = (r: CsvCell[]) => r[0] === 'Total' || r[0] === 'Net sales';

  return (
    <>
      <PageHeader
        title="Reports"
        description={report === 'stock' ? 'Stock value as of now.' : `${formatYmd(range.from)} – ${formatYmd(range.to)} (India time).`}
        actions={
          <a href={exportHref} className="btn" download>
            Export CSV
          </a>
        }
      />
      <nav className={styles.tabs} aria-label="Report">
        {REPORTS.map((r) => (
          <Link key={r} href={hrefWith('/admin/reports', base, { report: r })} aria-current={r === report ? 'page' : undefined}>
            {REPORT_LABELS[r]}
          </Link>
        ))}
      </nav>

      {report !== 'stock' && (
        <form className={styles.filters} method="get" aria-label="Date range">
          <input type="hidden" name="report" value={report} />
          <TextField name="from" label="From" type="date" defaultValue={range.from} max={today} />
          <TextField name="to" label="To" type="date" defaultValue={range.to} max={today} />
          <Button type="submit">Show</Button>
          <span className={styles.row} style={{ fontSize: 14 }}>
            {quick.map((q) => (
              <Link key={q.label} href={hrefWith('/admin/reports', base, { from: q.from, to: q.to })} style={{ textDecoration: 'underline' }}>
                {q.label}
              </Link>
            ))}
          </span>
        </form>
      )}

      <div className={styles.stack}>
        <p className={styles.hint} style={{ margin: 0 }}>
          {NOTES[report]}
        </p>
        {days && days.length > 1 && (
          <section className={styles.panel}>
            <LineChart points={days.map((d) => ({ day: d.day, value: d.net }))} format={(v) => inr2.format(v / 100).replace(/\.00$/, '')} label="Net sales per day" />
          </section>
        )}
        <section className={styles.panel}>
          {body.length === 0 ? (
            <p className={styles.hint}>Nothing in this period.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    {header!.map((h, i) => (
                      <th key={i} className={money.has(i) || typeof body[0]?.[i] === 'number' ? styles.num : undefined}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {body.map((r, ri) =>
                    r.length === 0 ? (
                      <tr key={ri} aria-hidden>
                        <td colSpan={header!.length} style={{ border: 0, padding: 6 }} />
                      </tr>
                    ) : r.length === 1 ? (
                      <tr key={ri} className={styles.recon}>
                        <td colSpan={header!.length}>{r[0]}</td>
                      </tr>
                    ) : (
                      <tr key={ri} className={isTotal(r) ? styles.totalRow : undefined} style={isTotal(r) ? { fontWeight: 700 } : undefined}>
                        {header!.map((_, i) => (
                          <td key={i} className={typeof r[i] === 'number' ? styles.num : undefined}>
                            {cell(r[i], i)}
                          </td>
                        ))}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
