import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, hrefWith, type Column, type SearchParams } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import { Button, SelectField } from '@/components/admin/Fields';
import { requirePermission } from '@/server/auth/session';
import { listCategoryOptions } from '@/server/catalog/categories';
import { INVENTORY_PAGE_SIZE, listInventory, lowStock, parseInventoryQuery, type InventoryRow } from '@/server/inventory/inventory';
import { getSettings } from '@/server/settings';
import adminStyles from '../admin.module.css';
import { PageHeader } from '../PageHeader';
import { AdjustStock } from './InventoryForms';
import styles from './inventory.module.css';

export const metadata: Metadata = { title: 'Inventory' };

export default async function InventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('inventory.manage', { redirect: true });
  const raw = await searchParams;
  const query = parseInventoryQuery(raw);
  const settings = await getSettings();
  const threshold = settings['inventory.lowStockThreshold'];
  const [{ rows, total }, counts, categories] = await Promise.all([listInventory(query, threshold), lowStock(threshold, 0), listCategoryOptions()]);
  const params: SearchParams = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const filtered = Boolean(query.q || query.filter || query.categoryId);

  const level = (r: InventoryRow) =>
    r.available <= 0 ? (
      <span className={`${styles.pill} ${styles.pillOut}`}>Out</span>
    ) : r.available <= threshold ? (
      <span className={`${styles.pill} ${styles.pillLow}`}>Low</span>
    ) : (
      <span className={`${styles.pill} ${styles.pillOk}`}>In stock</span>
    );

  const columns: Column<InventoryRow>[] = [
    {
      key: 'product',
      header: 'Product',
      sortable: true,
      render: (r) => (
        <span>
          <Link href={`/admin/products/${r.productId}`} style={{ fontWeight: 600 }}>
            {r.productName}
          </Link>
          {r.productStatus !== 'PUBLISHED' && <small className={styles.sub}>{r.productStatus.toLowerCase()}</small>}
          {!r.isActive && <small className={styles.sub}>variant inactive</small>}
        </span>
      ),
    },
    {
      key: 'variant',
      header: 'Colour / size',
      render: (r) => (
        <span style={{ whiteSpace: 'nowrap' }}>
          <span className={styles.swatch} style={{ background: r.colorHex }} />
          {r.colorName} · {r.size}
        </span>
      ),
    },
    { key: 'sku', header: 'SKU', sortable: true, render: (r) => <span className={styles.mono}>{r.sku}</span> },
    { key: 'stock', header: 'Stock', sortable: true, render: (r) => <span className={styles.num}>{r.stock}</span> },
    { key: 'reserved', header: 'Reserved', render: (r) => <span className={styles.num}>{r.reservedStock || '—'}</span> },
    {
      key: 'available',
      header: 'Available',
      sortable: true,
      render: (r) => (
        <span className={styles.num}>
          <b>{r.available}</b> {level(r)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (r) => (
        <span className={styles.row} style={{ flexWrap: 'nowrap' }}>
          <AdjustStock variantId={r.id} label={`${r.productName} · ${r.colorName} · ${r.size} (${r.sku})`} stock={r.stock} reserved={r.reservedStock} />
          <Link href={`/admin/inventory/${r.id}`} style={{ fontSize: 13, textDecoration: 'underline', whiteSpace: 'nowrap' }}>
            History
          </Link>
        </span>
      ),
    },
  ];

  const tab = (filter: 'low' | 'out' | undefined) => hrefWith('/admin/inventory', { q: query.q, categoryId: query.categoryId }, { filter });

  return (
    <>
      <PageHeader
        title="Inventory"
        description={`Website stock per variant. Reserved = held by unpaid orders. Low stock = ${threshold} or fewer available (change it in Settings).`}
        actions={
          <Link href="/admin/inventory/import" className="btn">
            Bulk update (CSV)
          </Link>
        }
      />
      <nav className={styles.tabs} aria-label="Stock level">
        <Link href={tab(undefined)} aria-current={!query.filter ? 'page' : undefined}>
          All variants
        </Link>
        <Link href={tab('low')} aria-current={query.filter === 'low' ? 'page' : undefined}>
          Low stock <span>{counts.low}</span>
        </Link>
        <Link href={tab('out')} aria-current={query.filter === 'out' ? 'page' : undefined}>
          Out of stock <span>{counts.out}</span>
        </Link>
      </nav>
      <form className={adminStyles.filters} method="get" aria-label="Filter inventory">
        {query.q && <input type="hidden" name="q" value={query.q} />}
        {query.filter && <input type="hidden" name="filter" value={query.filter} />}
        <SelectField name="categoryId" label="Category" placeholder="All categories" defaultValue={query.categoryId ?? ''} options={categories.map((c) => ({ value: c.id, label: c.label }))} />
        <div className={adminStyles.filterActions}>
          <Button type="submit">Apply</Button>
          {filtered && <Link href="/admin/inventory">Clear</Link>}
        </div>
      </form>
      <DataTable
        caption="Inventory"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={total}
        page={query.page}
        pageSize={INVENTORY_PAGE_SIZE}
        sort={query.sort}
        dir={query.dir}
        basePath="/admin/inventory"
        params={params}
        searchPlaceholder="SKU or product name"
        empty={<EmptyState title={filtered ? 'Nothing matches' : 'No variants yet'} description={filtered ? 'Try other filters.' : 'Variants appear here once products have sizes and colours.'} />}
      />
    </>
  );
}
