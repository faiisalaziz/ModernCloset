import type { Metadata } from 'next';
import Link from 'next/link';
import { formatYmd } from '@/lib/ist';
import { formatINR } from '@/lib/money';
import { can } from '@/lib/permissions';
import { requirePermission } from '@/server/auth/session';
import { loadDashboard } from '@/server/reports/dashboard';
import styles from './admin.module.css';
import inv from './inventory/inventory.module.css';
import { PageHeader } from './PageHeader';
import { LineChart } from './reports/LineChart';

export const metadata: Metadata = { title: 'Dashboard' };

/** ₹12.5k / ₹3.2L for chart axes. */
function compactINR(paise: number) {
  const r = paise / 100;
  const a = Math.abs(r);
  if (a >= 1e7) return `₹${(r / 1e7).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (a >= 1e5) return `₹${(r / 1e5).toFixed(1).replace(/\.0$/, '')}L`;
  if (a >= 1e3) return `₹${(r / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  return `₹${Math.round(r)}`;
}

export default async function DashboardPage() {
  const user = await requirePermission('dashboard.view', { redirect: true });
  const firstName = (user.name || user.email).split(/[\s@]/)[0];
  const money = can(user, 'reports.view');
  const d = await loadDashboard({ money });

  return (
    <div className={styles.stack}>
      <PageHeader
        title={`Hello, ${firstName}`}
        description={`${formatYmd(d.today, { weekday: 'long', day: 'numeric', month: 'long' })} · India time.${money ? ' Sales = paid orders minus processed refunds.' : ''}`}
        actions={
          money ? (
            <Link href="/admin/reports" className="btn">
              Reports
            </Link>
          ) : undefined
        }
      />

      {d.money && (
        <section className={inv.kpis} aria-label="Sales">
          {[
            { label: 'Net sales today', t: d.money.today },
            { label: 'Last 7 days', t: d.money.last7 },
            { label: 'Last 30 days', t: d.money.last30 },
          ].map(({ label, t }) => (
            <article key={label} className={inv.kpi}>
              <span className={inv.kpiLabel}>{label}</span>
              <span className={inv.kpiValue}>{formatINR(t.net)}</span>
              <small>
                {t.orders} order{t.orders === 1 ? '' : 's'}
                {t.refunds ? ` · ${formatINR(t.refunds)} refunded` : ''}
              </small>
            </article>
          ))}
          <article className={inv.kpi}>
            <span className={inv.kpiLabel}>Average order (30 days)</span>
            <span className={inv.kpiValue}>{d.money.last30.orders ? formatINR(d.money.last30.aov) : '—'}</span>
            <small>Net sales ÷ orders</small>
          </article>
        </section>
      )}

      <section className={inv.kpis} aria-label="Needs attention">
        <article className={inv.kpi}>
          <span className={inv.kpiLabel}>Orders to ship</span>
          <span className={inv.kpiValue}>{d.toPack + d.packing}</span>
          <small>
            {d.toPack} paid, {d.packing} being packed · <Link href="/admin/orders?status=PAID">Open</Link>
          </small>
        </article>
        <article className={inv.kpi}>
          <span className={inv.kpiLabel}>Low stock</span>
          <span className={inv.kpiValue}>{d.lowStockCount}</span>
          <small>
            {d.outOfStockCount} out of stock · <Link href="/admin/inventory?filter=low">Inventory</Link>
          </small>
        </article>
        <article className={inv.kpi}>
          <span className={inv.kpiLabel}>Payment failures</span>
          <span className={inv.kpiValue}>{d.paymentFailures7}</span>
          <small>
            Last 7 days · <Link href="/admin/payment-issues">Payment issues</Link>
          </small>
        </article>
        <article className={inv.kpi}>
          <span className={inv.kpiLabel}>Return requests</span>
          <span className={inv.kpiValue}>{d.pendingReturns}</span>
          <small>
            <Link href="/admin/orders?status=RETURN_REQUESTED">Review</Link>
          </small>
        </article>
      </section>

      {d.money && (
        <section className={inv.panel} aria-labelledby="d-chart">
          <h2 id="d-chart">Net sales, last 30 days</h2>
          <LineChart points={d.money.days.map((x) => ({ day: x.day, value: x.net }))} format={compactINR} label="Net sales per day for the last 30 days" />
        </section>
      )}

      <div className={inv.twoCol}>
        {d.money && (
          <section className={inv.panel} aria-labelledby="d-top">
            <h2 id="d-top">Top products (30 days)</h2>
            {d.money.top.length === 0 ? (
              <p className={inv.hint}>No sales yet.</p>
            ) : (
              <ol className={inv.list}>
                {d.money.top.map((p) => (
                  <li key={p.key}>
                    <span>{p.name}</span>
                    <span className={inv.num}>
                      {p.units} sold · {formatINR(p.sales)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
        <section className={inv.panel} aria-labelledby="d-low">
          <h2 id="d-low">Running low</h2>
          {d.lowStock.length === 0 ? (
            <p className={inv.hint}>Nothing at or below {d.threshold} available.</p>
          ) : (
            <ul className={inv.list}>
              {d.lowStock.map((v) => (
                <li key={v.id}>
                  <Link href={`/admin/inventory/${v.id}`}>
                    {v.productName} · {v.colorName} · {v.size}
                  </Link>
                  <span className={`${inv.pill} ${v.available <= 0 ? inv.pillOut : inv.pillLow}`}>{v.available <= 0 ? 'Out' : `${v.available} left`}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
