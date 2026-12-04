'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button, SelectField, TextField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { useUnsavedChanges } from '@/components/admin/useUnsavedChanges';
import { cmToInches, type SizeGuideTable } from '@/lib/catalog/size-units';
import styles from '../manage.module.css';
import { deleteSizeGuideAction, saveSizeGuideAction } from './actions';

type Props = {
  id?: string;
  initial: { name: string; categoryId: string; table: SizeGuideTable };
  categories: { id: string; name: string }[];
  productCount: number;
};

export function SizeGuideEditor({ id, initial, categories, productCount }: Props) {
  const toast = useToast();
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [table, setTable] = useState(initial.table);
  const [unit, setUnit] = useState<'cm' | 'in'>('cm');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const dirty = JSON.stringify({ name, categoryId, table }) !== JSON.stringify(initial);
  useUnsavedChanges(dirty && !saving);

  const setCell = (r: number, c: number, value: string) => setTable((t) => ({ ...t, rows: t.rows.map((row, i) => (i === r ? row.map((v, j) => (j === c ? value : v)) : row)) }));
  const setColumn = (c: number, value: string) => setTable((t) => ({ ...t, columns: t.columns.map((v, j) => (j === c ? value : v)) }));
  const addRow = () => setTable((t) => ({ ...t, rows: [...t.rows, t.columns.map(() => '')] }));
  const removeRow = (r: number) => setTable((t) => ({ ...t, rows: t.rows.filter((_, i) => i !== r) }));
  const moveRow = (r: number, to: number) =>
    setTable((t) => {
      if (to < 0 || to >= t.rows.length) return t;
      const rows = [...t.rows];
      const [row] = rows.splice(r, 1);
      rows.splice(to, 0, row!);
      return { ...t, rows };
    });
  const addColumn = () => setTable((t) => ({ columns: [...t.columns, 'Measurement'], rows: t.rows.map((r) => [...r, '']) }));
  const removeColumn = (c: number) => setTable((t) => ({ columns: t.columns.filter((_, j) => j !== c), rows: t.rows.map((r) => r.filter((_, j) => j !== c)) }));

  async function save() {
    setSaving(true);
    setErrors({});
    const r = await saveSizeGuideAction(id ?? null, { name, categoryId, table });
    setSaving(false);
    if (!r.ok) {
      setErrors(('errors' in r && r.errors) || {});
      toast.show(r.message ?? 'Please fix the highlighted cells.', 'error');
      return;
    }
    toast.show('Size guide saved.');
    router.refresh();
  }

  const cellError = (r: number, c: number) => errors[`table.rows.${r}.${c}`];
  const allErrors = [...new Set(Object.entries(errors).filter(([k]) => k.startsWith('table')).map(([, v]) => v))];

  return (
    <div className={styles.stack}>
      <section className={styles.panel}>
        <div className={styles.grid2}>
          <TextField name="name" label="Name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} placeholder="Jackets – regular fit" />
          <SelectField
            name="categoryId"
            label="Category"
            placeholder="None"
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            error={errors.categoryId}
            hint="Products in this category can pick this guide."
          />
        </div>
      </section>

      <section className={styles.panel} aria-labelledby="sg-table">
        <h2 id="sg-table">Measurements (cm)</h2>
        <p className={styles.hint}>First column is the size label. Measurements are numbers like 96 or ranges like 96-100.</p>
        <div className={styles.tableWrap}>
          <table className={styles.editTable}>
            <thead>
              <tr>
                {table.columns.map((col, c) => (
                  <th key={c} scope="col">
                    <input value={col} maxLength={30} aria-label={`Column ${c + 1} name`} aria-invalid={errors[`table.columns.${c}`] ? true : undefined} onChange={(e) => setColumn(c, e.target.value)} />
                    {c > 0 && (
                      <div className={styles.colTools}>
                        <button type="button" className={styles.iconButton} onClick={() => removeColumn(c)} disabled={table.columns.length <= 2} aria-label={`Remove column ${col}`}>
                          ×
                        </button>
                      </div>
                    )}
                  </th>
                ))}
                <th>
                  <Button type="button" variant="secondary" onClick={addColumn} disabled={table.columns.length >= 10}>
                    + Column
                  </Button>
                </th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c}>
                      <input
                        value={cell}
                        maxLength={20}
                        inputMode={c === 0 ? 'text' : 'decimal'}
                        placeholder={c === 0 ? 'Size' : 'cm'}
                        aria-label={`${table.columns[c] ?? 'Cell'} for row ${r + 1}`}
                        aria-invalid={cellError(r, c) ? true : undefined}
                        title={cellError(r, c)}
                        onChange={(e) => setCell(r, c, e.target.value)}
                      />
                    </td>
                  ))}
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" className={styles.iconButton} onClick={() => moveRow(r, r - 1)} disabled={r === 0} aria-label={`Move row ${r + 1} up`}>
                      ↑
                    </button>
                    <button type="button" className={styles.iconButton} onClick={() => moveRow(r, r + 1)} disabled={r === table.rows.length - 1} aria-label={`Move row ${r + 1} down`}>
                      ↓
                    </button>
                    <button type="button" className={styles.iconButton} onClick={() => removeRow(r)} disabled={table.rows.length <= 1} aria-label={`Remove row ${r + 1}`}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={styles.row}>
          <Button type="button" variant="secondary" onClick={addRow} disabled={table.rows.length >= 40}>
            + Size row
          </Button>
        </div>
        {allErrors.length > 0 && (
          <ul className={styles.errorList} role="alert">
            {allErrors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="sg-preview">
        <div className={styles.spread}>
          <h2 id="sg-preview" style={{ margin: 0, font: '800 22px var(--serif)' }}>
            Preview
          </h2>
          <div className={styles.toggle} role="group" aria-label="Units">
            <button type="button" aria-pressed={unit === 'cm'} onClick={() => setUnit('cm')}>
              cm
            </button>
            <button type="button" aria-pressed={unit === 'in'} onClick={() => setUnit('in')}>
              inches
            </button>
          </div>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.preview}>
            <thead>
              <tr>
                {table.columns.map((c, i) => (
                  <th key={i} scope="col">
                    {c || '—'}
                    {i > 0 ? ` (${unit})` : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c}>{c === 0 ? cell || '—' : cell ? (unit === 'in' ? cmToInches(cell) : cell) : '—'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className={styles.sticky}>
        <span className={dirty ? styles.dirty : styles.muted}>{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
        <div className={styles.row}>
          {id && (
            <ConfirmDialog
              title={`Delete “${initial.name}”?`}
              tone="danger"
              confirmLabel="Delete"
              description={productCount ? `${productCount} product${productCount === 1 ? ' uses' : 's use'} it, so it can’t be deleted yet.` : 'This can’t be undone.'}
              onConfirm={async () => {
                const r = await deleteSizeGuideAction(id);
                if (r && !r.ok) throw new Error(r.message);
              }}
              trigger={(open) => (
                <Button type="button" variant="secondary" onClick={open}>
                  Delete
                </Button>
              )}
            />
          )}
          <Button type="button" onClick={save} disabled={saving || (!dirty && Boolean(id))}>
            {saving ? 'Saving…' : id ? 'Save size guide' : 'Create size guide'}
          </Button>
        </div>
      </div>
    </div>
  );
}
