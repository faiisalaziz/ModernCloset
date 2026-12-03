// Numbers for the admin dashboard (India days). Money follows ./definition.ts via ./reports.ts.

import { db } from '@/lib/db';
import { addDays, dayRange, istYmd } from '@/lib/ist';
import { getSettings } from '@/server/settings';
import { lowStock } from '@/server/inventory/inventory';
import { salesByDay, salesByProduct, salesTotals } from './reports';

export async function loadDashboard(opts: { money: boolean }, now = new Date()) {
  const today = istYmd(now);
  const settings = await getSettings();
  const threshold = settings['inventory.lowStockThreshold'];
  const last7 = dayRange(addDays(today, -6), today);
  const last30 = dayRange(addDays(today, -29), today);

  const [needsAction, stock, failures7, returns] = await Promise.all([
    db.order.groupBy({ by: ['status'], where: { status: { in: ['PAID', 'PROCESSING'] } }, _count: { _all: true } }),
    lowStock(threshold),
    db.payment.count({ where: { status: 'FAILED', failedAt: { gte: last7.start, lt: last7.end } } }),
    db.order.count({ where: { status: 'RETURN_REQUESTED' } }),
  ]);

  const counts = Object.fromEntries(needsAction.map((g) => [g.status, g._count._all]));
  const base = {
    today,
    threshold,
    toPack: counts.PAID ?? 0,
    packing: counts.PROCESSING ?? 0,
    lowStockCount: stock.low,
    outOfStockCount: stock.out,
    lowStock: stock.rows,
    paymentFailures7: failures7,
    pendingReturns: returns,
  };
  if (!opts.money) return { ...base, money: null };

  const [t, w, m, days, top] = await Promise.all([
    salesTotals(dayRange(today, today)),
    salesTotals(last7),
    salesTotals(last30),
    salesByDay(last30),
    salesByProduct(last30),
  ]);
  return { ...base, money: { today: t, last7: w, last30: m, days, top: top.rows.slice(0, 5) } };
}
