import type { Metadata } from 'next';
import Link from 'next/link';
import { DataTable, type Column, type SearchParams } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import { Button, SelectField } from '@/components/admin/Fields';
import { INDIAN_STATES } from '@/lib/india';
import { formatINR, paiseToRupeesInput } from '@/lib/money';
import { requirePermission } from '@/server/auth/session';
import { getSettings } from '@/server/settings';
import { listPincodes, parsePincodeQuery } from '@/server/shipping/pincodes';
import adminStyles from '../admin.module.css';
import styles from '../manage.module.css';
import { PageHeader } from '../PageHeader';
import { AddPincode, CsvImport, PincodeControls } from './PincodeTools';

export const metadata: Metadata = { title: 'Pincodes' };

type Row = Awaited<ReturnType<typeof listPincodes>>['rows'][number];

export default async function PincodesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('settings.manage', { redirect: true });
  const raw = await searchParams;
  const query = parsePincodeQuery(raw);
  const [{ rows, total, activeCount }, settings] = await Promise.all([listPincodes(query), getSettings()]);
  const params: SearchParams = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const flatFee = formatINR(settings['shipping.flatFeePaise']);

  const columns: Column<Row>[] = [
    { key: 'pincode', header: 'Pincode', sortable: true, render: (r) => <b style={{ fontVariantNumeric: 'tabular-nums' }}>{r.pincode}</b> },
    { key: 'city', header: 'City', sortable: true, render: (r) => r.city },
    { key: 'state', header: 'State', sortable: true, render: (r) => r.state },
    {
      key: 'charge',
      header: 'Shipping',
      render: (r) => <PincodeControls key={`${r.id}:${r.updatedAt.toISOString()}`} id={r.id} pincode={r.pincode} isActive={r.isActive} charge={paiseToRupeesInput(r.shippingCharge)} flatFee={flatFee} />,
    },
  ];

  return (
    <>
      <PageHeader title="Serviceable pincodes" description={`${activeCount} active pincode${activeCount === 1 ? '' : 's'}. Empty shipping charge = the flat fee (${flatFee}) from Settings.`} />
      <div className={styles.stack}>
        <div className={styles.grid2} style={{ alignItems: 'start' }}>
          <AddPincode states={INDIAN_STATES.map((s) => s.name)} />
          <CsvImport />
        </div>

        <form className={adminStyles.filters} method="get" aria-label="Filter pincodes" style={{ marginBottom: 0 }}>
          {query.q && <input type="hidden" name="q" value={query.q} />}
          <SelectField
            name="status"
            label="Status"
            placeholder="All"
            defaultValue={query.status ?? ''}
            options={[
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Inactive' },
            ]}
          />
          <div className={adminStyles.filterActions}>
            <Button type="submit">Apply</Button>
            {query.status && <Link href="/admin/pincodes">Clear</Link>}
          </div>
        </form>

        <DataTable
          caption="Serviceable pincodes"
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          total={total}
          page={query.page}
          pageSize={query.pageSize}
          sort={query.sort}
          dir={query.dir}
          basePath="/admin/pincodes"
          params={params}
          searchPlaceholder="Search pincode, city or state"
          empty={<EmptyState title={query.q || query.status ? 'No matching pincodes' : 'No pincodes yet'} description="Add one above, or import a CSV." />}
        />
      </div>
    </>
  );
}
