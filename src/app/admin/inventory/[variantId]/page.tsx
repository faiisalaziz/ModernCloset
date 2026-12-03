import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { paiseToRupeesInput } from '@/lib/money';
import { requirePermission } from '@/server/auth/session';
import { REASON_LABELS, variantHistory } from '@/server/inventory/inventory';
import { PageHeader } from '../../PageHeader';
import { AdjustStock, CostForm } from '../InventoryForms';
import styles from '../inventory.module.css';

export const metadata: Metadata = { title: 'Stock history' };

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

export default async function VariantHistoryPage({ params }: { params: Promise<{ variantId: string }> }) {
  await requirePermission('inventory.manage', { redirect: true });
  const { variantId } = await params;
  const h = /^[a-z0-9]{1,40}$/i.test(variantId) ? await variantHistory(variantId) : null;
  if (!h) notFound();
  const { variant: v, movements } = h;
  const label = `${v.product.name} · ${v.color.name} · ${v.size}`;

  return (
    <>
      <p style={{ margin: '0 0 8px' }}>
        <Link href="/admin/inventory" style={{ fontSize: 14, textDecoration: 'underline' }}>
          ← Inventory
        </Link>
      </p>
      <PageHeader title={v.sku} description={label} actions={<AdjustStock variantId={v.id} label={`${label} (${v.sku})`} stock={v.stock} reserved={v.reservedStock} />} />
      <div className={styles.stack}>
        <section className={styles.kpis} aria-label="Stock now">
          <div className={styles.kpi}>
            <span className={styles.kpiLabel}>In stock</span>
            <span className={styles.kpiValue}>{v.stock}</span>
          </div>
          <div className={styles.kpi}>
            <span className={styles.kpiLabel}>Held for unpaid orders</span>
            <span className={styles.kpiValue}>{v.reservedStock}</span>
          </div>
          <div className={styles.kpi}>
            <span className={styles.kpiLabel}>Available to sell</span>
            <span className={styles.kpiValue}>{v.stock - v.reservedStock}</span>
          </div>
        </section>

        <section className={styles.panel}>
          <h2>Cost price</h2>
          <CostForm variantId={v.id} cost={paiseToRupeesInput(v.costPrice)} />
        </section>

        <section className={styles.panel} aria-labelledby="h-moves">
          <h2 id="h-moves">Movements</h2>
          <p className={styles.hint}>
            Newest first (last 100). “Held” and “released” change what is reserved for unpaid orders, not the stock itself; a sale takes the units out of stock.
          </p>
          {movements.length === 0 ? (
            <p className={styles.hint}>No movements yet.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>What</th>
                    <th className={styles.num}>Change</th>
                    <th>Details</th>
                    <th>By</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map((m) => {
                    const reservation = m.reason === 'RESERVE' || m.reason === 'RELEASE';
                    return (
                      <tr key={m.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{when.format(m.createdAt)}</td>
                        <td>{REASON_LABELS[m.reason] ?? m.reason}</td>
                        <td className={`${styles.num} ${reservation ? '' : m.change > 0 ? styles.up : styles.down}`}>
                          {m.change > 0 ? `+${m.change}` : m.change}
                          {reservation && <small className={styles.sub}>reserved</small>}
                        </td>
                        <td>
                          {m.orderNumber ? (
                            <Link href={`/admin/orders/${m.orderNumber}`} style={{ textDecoration: 'underline' }}>
                              {m.orderNumber}
                            </Link>
                          ) : (
                            (m.note ?? (m.refType === 'ProductForm' ? 'Edited on the product form' : '—'))
                          )}
                        </td>
                        <td>{m.createdBy ? (m.createdBy.name ?? m.createdBy.email) : 'System / customer'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
