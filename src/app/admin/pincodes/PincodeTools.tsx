'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useRef, useState } from 'react';
import { Button, SelectField, TextField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { formatINR } from '@/lib/money';
import { MAX_IMPORT_BYTES, PINCODE_CSV_TEMPLATE } from '@/lib/shipping/pincode-csv';
import styles from '../manage.module.css';
import { addPincodeAction, importPincodesAction, previewImportAction, updatePincodeAction, type AddPincodeState } from './actions';

const errText = (r: { ok: boolean; message?: string; errors?: Record<string, string> }) => r.message ?? Object.values(r.errors ?? {})[0] ?? 'Something went wrong.';

// ───────── Add one ─────────

export function AddPincode({ states }: { states: string[] }) {
  const toast = useToast();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<AddPincodeState, FormData>(addPincodeAction, {});

  useEffect(() => {
    if (!state.at) return;
    if (state.ok) {
      toast.show(state.message ?? 'Added.');
      formRef.current?.reset();
      router.refresh();
    } else if (!state.errors) toast.show(state.message ?? 'Could not add.', 'error');
  }, [state, toast, router]);

  const errors = state.ok ? {} : (state.errors ?? {});
  return (
    <form ref={formRef} action={action} className={styles.panel} noValidate aria-labelledby="add-pin">
      <h2 id="add-pin">Add a pincode</h2>
      <div className={styles.grid2}>
        <TextField name="pincode" label="Pincode" inputMode="numeric" maxLength={6} required error={errors.pincode} />
        <TextField name="city" label="City" maxLength={100} required error={errors.city} />
        <SelectField name="state" label="State" placeholder="Choose…" required options={states.map((s) => ({ value: s, label: s }))} error={errors.state} />
        <TextField name="shippingCharge" label="Shipping charge ₹" inputMode="decimal" placeholder="Flat fee" error={errors.shippingCharge} />
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Adding…' : 'Add pincode'}
        </Button>
      </div>
    </form>
  );
}

// ───────── Per-row controls ─────────

export function PincodeControls({ id, pincode, isActive, charge, flatFee }: { id: string; pincode: string; isActive: boolean; charge: string; flatFee: string }) {
  const toast = useToast();
  const router = useRouter();
  const [active, setActive] = useState(isActive);
  const [value, setValue] = useState(charge);
  const [busy, setBusy] = useState(false);

  async function toggle(next: boolean) {
    setActive(next);
    const r = await updatePincodeAction(id, { isActive: next });
    if (!r.ok) {
      setActive(!next);
      return toast.show(errText(r), 'error');
    }
    toast.show(`${pincode} ${next ? 'activated' : 'deactivated'}.`);
    router.refresh();
  }

  async function saveCharge() {
    if (value === charge) return;
    setBusy(true);
    const r = await updatePincodeAction(id, { shippingCharge: value });
    setBusy(false);
    if (!r.ok) return toast.show(errText(r), 'error');
    toast.show(value ? `${pincode}: shipping ₹${value}.` : `${pincode}: uses the flat fee.`);
    router.refresh();
  }

  return (
    <span className={styles.row} style={{ flexWrap: 'nowrap' }}>
      <input
        className={styles.chargeInput}
        inputMode="decimal"
        placeholder={flatFee}
        aria-label={`Shipping charge for ${pincode} in rupees`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={saveCharge}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), void saveCharge())}
        disabled={busy}
      />
      <label className={styles.switch}>
        <input type="checkbox" checked={active} onChange={(e) => void toggle(e.target.checked)} aria-label={`${pincode} active`} />
        {active ? 'Active' : 'Off'}
      </label>
    </span>
  );
}

// ───────── CSV import ─────────

type Preview = Extract<Awaited<ReturnType<typeof previewImportAction>>, { ok: true }>;

export function CsvImport() {
  const toast = useToast();
  const router = useRouter();
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function reset() {
    setText(null);
    setPreview(null);
    setFileName('');
    if (inputRef.current) inputRef.current.value = '';
  }

  async function choose(file: File) {
    reset();
    if (file.size > MAX_IMPORT_BYTES) return toast.show('The file is larger than 1 MB. Split it into smaller files.', 'error');
    const content = await file.text();
    setFileName(file.name);
    setBusy(true);
    const r = await previewImportAction(content);
    setBusy(false);
    if (!r.ok) return toast.show(r.message, 'error');
    setText(content);
    setPreview(r);
  }

  async function runImport() {
    if (!text) return;
    setBusy(true);
    const r = await importPincodesAction(text);
    setBusy(false);
    if (!r.ok) return toast.show(r.message, 'error');
    toast.show(`Imported: ${r.created} new, ${r.updated} updated${r.skipped ? `, ${r.skipped} skipped` : ''}.`);
    reset();
    router.refresh();
  }

  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(PINCODE_CSV_TEMPLATE)}`;

  return (
    <section className={styles.panel} aria-labelledby="csv-import">
      <h2 id="csv-import">Import from CSV</h2>
      <p className={styles.hint}>
        Columns: pincode, city, state, shipping_charge (optional, ₹), active (optional, yes/no). Existing pincodes are updated.{' '}
        <a href={template} download="pincodes-template.csv" style={{ textDecoration: 'underline' }}>
          Download template
        </a>
      </p>
      <label className="btn btn--light" style={{ justifySelf: 'start', cursor: busy ? 'progress' : 'pointer', border: '1.5px solid var(--stone)' }}>
        {busy && !preview ? 'Checking…' : 'Choose CSV file'}
        <input ref={inputRef} type="file" accept=".csv,text/csv" className="visually-hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && void choose(e.target.files[0])} />
      </label>

      {preview && (
        <div className={styles.importReport} aria-live="polite">
          <p className={preview.errorCount ? styles.alert : styles.ok}>
            <b>{fileName}</b>: {preview.creates} new, {preview.updates} to update
            {preview.errorCount ? `, ${preview.errorCount} row${preview.errorCount === 1 ? '' : 's'} with errors (will be skipped)` : ', no errors'}.
          </p>

          {preview.errorCount > 0 && (
            <details open>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Error report</summary>
              <div className={styles.scroll}>
                <table className={styles.reportTable}>
                  <thead>
                    <tr>
                      <th scope="col">Line</th>
                      <th scope="col">Problem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.errors.map((e, i) => (
                      <tr key={i}>
                        <td>{e.line || '—'}</td>
                        <td>{e.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.errorCount > preview.errors.length && <p className={styles.muted}>Showing the first {preview.errors.length} errors.</p>}
            </details>
          )}

          {preview.total > 0 && (
            <details>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Preview (first {preview.sample.length} of {preview.total})</summary>
              <div className={styles.scroll}>
                <table className={styles.reportTable}>
                  <thead>
                    <tr>
                      <th scope="col">Pincode</th>
                      <th scope="col">City</th>
                      <th scope="col">State</th>
                      <th scope="col">Shipping</th>
                      <th scope="col">Active</th>
                      <th scope="col">Will</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.sample.map((r) => (
                      <tr key={r.pincode}>
                        <td>{r.pincode}</td>
                        <td>{r.city}</td>
                        <td>{r.state}</td>
                        <td>{r.shippingCharge === null ? 'Flat fee' : formatINR(r.shippingCharge)}</td>
                        <td>{r.isActive ? 'Yes' : 'No'}</td>
                        <td>{r.action === 'create' ? 'Add' : 'Update'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          <div className={styles.row}>
            <Button type="button" onClick={runImport} disabled={busy || preview.total === 0}>
              {busy ? 'Importing…' : preview.errorCount ? `Import ${preview.total} valid rows, skip ${preview.errorCount}` : `Import ${preview.total} rows`}
            </Button>
            <Button type="button" variant="secondary" onClick={reset} disabled={busy}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
