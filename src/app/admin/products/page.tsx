/* eslint-disable @next/next/no-img-element -- Cloudinary already resizes and optimises these */
import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, type Column, type SearchParams } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import { Button, SelectField } from '@/components/admin/Fields';
import { imageUrl } from '@/lib/catalog/image-rules';
import { db } from '@/lib/db';
import { formatINR } from '@/lib/money';
import { requirePermission } from '@/server/auth/session';
import { listProducts, parseProductListQuery } from '@/server/catalog/products';
import adminStyles from '../admin.module.css';
import { PageHeader } from '../PageHeader';
import { BulkBar, SelectAll } from './BulkBar';
import { FlashToast } from './FlashToast';
import styles from './products.module.css';
import { listCategoryOptions } from '@/server/catalog/categories';

export const metadata: Metadata = { title: 'Products' };

type Row = Awaited<ReturnType<typeof listProducts>>['rows'][number];

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('products.manage', { redirect: true });
  const raw = await searchParams;
  const query = parseProductListQuery(raw);
  const [{ rows, total, threshold }, categories, missingHsn] = await Promise.all([
    listProducts(query),
    listCategoryOptions(),
    // Published before HSN became required: their invoices would print without an HSN.
    db.product.count({ where: { status: 'PUBLISHED', hsnCode: null } }),
  ]);
  const params: SearchParams = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const filtered = Boolean(query.q || query.categoryId || query.status || query.tag);

  const columns: Column<Row>[] = [
    {
      key: 'select',
      header: '',
      render: (r) => <input type="checkbox" name="ids" value={r.id} form="bulk-form" aria-label={`Select ${r.name}`} />,
    },
    {
      key: 'image',
      header: 'Image',
      render: (r) =>
        r.cover ? (
          <img className={styles.thumb} src={imageUrl(r.cover.url, 'w_96,h_120,c_fill')} alt={r.cover.alt ?? ''} loading="lazy" />
        ) : (
          <span className={`${styles.thumb} ${styles.thumbEmpty}`}>No image</span>
        ),
    },
    {
      key: 'name',
      header: 'Product',
      sortable: true,
      render: (r) => (
        <span className={styles.nameCell}>
          <Link href={`/admin/products/${r.id}`}>{r.name}</Link>
          <span className={styles.sub}>
            {r.category}
            {r.tags.length ? ` · ${r.tags.join(', ')}` : ''}
          </span>
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortable: true, render: (r) => <span className={`${styles.status} ${styles[`status_${r.status}`]}`}>{r.status.toLowerCase()}</span> },
    {
      key: 'price',
      header: 'Price',
      render: (r) =>
        r.minPrice === null ? <span className={styles.sub}>No variants</span> : r.minPrice === r.maxPrice ? formatINR(r.minPrice) : `${formatINR(r.minPrice)} – ${formatINR(r.maxPrice!)}`,
    },
    {
      key: 'stock',
      header: 'Stock',
      render: (r) => (
        <span style={{ whiteSpace: 'nowrap' }}>
          {r.totalStock}
          {r.lowStock > 0 && (
            <span className={styles.low} title={`${r.lowStock} variant(s) at or below ${threshold}`}>
              ⚠ {r.lowStock} low
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'updatedAt',
      header: 'Updated',
      sortable: true,
      render: (r) => <span className={styles.sub}>{new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }).format(r.updatedAt)}</span>,
    },
  ];

  return (
    <>
      <FlashToast params={params} />
      <PageHeader
        title="Products"
        description="Everything in the catalogue. Archived products are hidden unless you filter for them."
        actions={
          <Link href="/admin/products/new" className="btn btn--solid">
            + New product
          </Link>
        }
      />

      {missingHsn > 0 && (
        <p className={adminStyles.alert} role="status">
          {missingHsn} published product{missingHsn === 1 ? ' has' : 's have'} no HSN code. GST invoices need one: open {missingHsn === 1 ? 'it' : 'each'} and add the HSN.{' '}
          <Link href="/admin/products?status=PUBLISHED">Show published products</Link>
        </p>
      )}

      <form className={adminStyles.filters} method="get" aria-label="Filter products">
        {query.q && <input type="hidden" name="q" value={query.q} />}
        <SelectField name="categoryId" label="Category" placeholder="All categories" defaultValue={query.categoryId ?? ''} options={categories.map((c) => ({ value: c.id, label: c.label }))} />
        <SelectField
          name="status"
          label="Status"
          placeholder="Active (not archived)"
          defaultValue={query.status ?? ''}
          options={[
            { value: 'PUBLISHED', label: 'Published' },
            { value: 'DRAFT', label: 'Draft' },
            { value: 'ARCHIVED', label: 'Archived' },
          ]}
        />
        <SelectField
          name="tag"
          label="Tag"
          placeholder="Any tag"
          defaultValue={query.tag ?? ''}
          options={[
            { value: 'NEW', label: 'New' },
            { value: 'BESTSELLER', label: 'Bestseller' },
            { value: 'LIMITED', label: 'Limited' },
          ]}
        />
        <div className={adminStyles.filterActions}>
          <Button type="submit">Apply</Button>
          {filtered && <Link href="/admin/products">Clear</Link>}
        </div>
      </form>

      <div className={styles.bulk}>
        <SelectAll />
        <BulkBar />
      </div>

      <DataTable
        caption="Products"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        total={total}
        page={query.page}
        pageSize={query.pageSize}
        sort={query.sort}
        dir={query.dir}
        basePath="/admin/products"
        params={params}
        searchPlaceholder="Search name or SKU"
        empty={
          <EmptyState
            title={filtered ? 'No matching products' : 'No products yet'}
            description={filtered ? 'Try another search or remove a filter.' : 'Add your first product to start building the catalogue.'}
            action={!filtered && <Link href="/admin/products/new">Add a product</Link>}
          />
        }
      />
    </>
  );
}
