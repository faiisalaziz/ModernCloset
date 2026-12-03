'use client';

import { useRef, useState, useTransition } from 'react';
import { Button } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { toCsv } from '@/lib/csv';
import { MAX_CSV_BYTES } from '@/lib/inventory/csv-rules';
import { formatINR } from '@/lib/money';
import type { BulkPreview } from '@/server/inventory/bulk';
import type { StockCsvError } from '@/lib/inventory/csv-rules';
import { applyCsvAction, previewCsvAction } from '../actions';
import styles from '../inventory.module.css';

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const REASON = { RESTOCK: 'Restock', DAMAGED: 'Damaged', CORRECTION: 'Correction', TRANSFER: 'Store transfer' } as const;

export function BulkImport() {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [applyErrors, setApplyErrors] = useState<StockCsvError[] | null>(null);
  const [pending, start] = useTransition();

  function reset() {
    setText(null);
    setPreview(null);
    setApplyErrors(null);
    setFileName('');
    if (input.current) input.current.value = '';
  }

  async function onFile(file: File | undefined) {
    setPreview(null);
    setApplyErrors(null);
    if (!file) return;
    if (file.size > MAX_CSV_BYTES) {
      toast.show('That file is larger than 512 KB. Split it into smaller files.', 'error');
      return;
    }
    const t = await file.text();
    setText(t);
    setFileName(file.name);
    start(async () => setPreview((await previewCsvAction(t)) as BulkPreview));
  }

  function apply() {
    if (!text) return;
    start(async () => {
      const r = await applyCsvAction(text);
      if (r.ok) {
        toast.show(r.message);
        reset();
      } else {
        toast.show(r.message, 'error');
        setApplyErrors(r.errors);
      }
    });
  }

  const errors = applyErrors ?? preview?.errors ?? [];
  const changed = preview?.rows.filter((r) => r.change !== 0 || (r.cost !== undefined && r.cost !== r.costBefore)) ?? [];

  return (
    <div className={styles.stack}>
      <section className={styles.panel}>
        <h2>1. Choose a CSV file</h2>
        <p className={styles.hint}>
          Columns: <code>sku</code> and either <code>quantity</code> (set stock to this number) or <code>change</code> (e.g. <code>5</code> or <code>-2</code>). Optional:{' '}
          <code>reason</code> (restock, damaged, correction, transfer) and <code>cost</code> (₹ per piece). Up to 2,000 rows. Units held for unpaid orders can’t be removed.
        </p>
        <div className={styles.row}>
          <input ref={input} type="file" accept=".csv,text/csv" onChange={(e) => onFile(e.target.files?.[0])} aria-label="CSV file" />
          <button type="button" className={styles.linkButton} onClick={() => download('stock-template.csv', toCsv([['sku', 'change', 'reason', 'cost'], ['MC-JAC-BLK-M-001', 10, 'restock', 1450], ['MC-TEE-NVY-L-002', -1, 'damaged', null]]))}>
            Download a template
          </button>
        </div>
        {pending && <p className={styles.hint}>Checking…</p>}
      </section>

      {preview?.fileError && (
        <p className={styles.errorBox} role="alert">
          {preview.fileError}
        </p>
      )}

      {preview && !preview.fileError && (
        <section className={styles.panel} aria-live="polite">
          <h2>2. Check the changes</h2>
          <p>
            <b>{fileName}</b>: {preview.rows.length} valid row{preview.rows.length === 1 ? '' : 's'}, {changed.length} with changes, {errors.length} error{errors.length === 1 ? '' : 's'}.
          </p>

          {errors.length > 0 && (
            <div className={styles.errorBox} role="alert">
              <p style={{ margin: '0 0 8px' }}>
                <b>{applyErrors ? 'Stock changed since the preview.' : 'Fix these rows and choose the file again.'}</b> Nothing is saved while any row has an error.
              </p>
              <ul className={styles.errorList}>
                {errors.slice(0, 50).map((e) => (
                  <li key={`${e.line}-${e.sku}`}>
                    Line {e.line}
                    {e.sku ? ` (${e.sku})` : ''}: {e.message}
                  </li>
                ))}
              </ul>
              {errors.length > 50 && <p>…and {errors.length - 50} more.</p>}
              <button type="button" className={styles.linkButton} onClick={() => download('stock-import-errors.csv', toCsv([['line', 'sku', 'error'], ...errors.map((e) => [e.line, e.sku, e.message])]))}>
                Download the error report
              </button>
            </div>
          )}

          {changed.length > 0 && (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>SKU</th>
                    <th>Product</th>
                    <th className={styles.num}>Now</th>
                    <th className={styles.num}>Change</th>
                    <th className={styles.num}>New</th>
                    <th>Reason</th>
                    <th className={styles.num}>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {changed.slice(0, 300).map((r) => (
                    <tr key={r.sku}>
                      <td>{r.line}</td>
                      <td className={styles.mono}>{r.sku}</td>
                      <td>
                        {r.product}
                        <small className={styles.sub}>{r.variant}</small>
                      </td>
                      <td className={styles.num}>{r.current}</td>
                      <td className={`${styles.num} ${r.change > 0 ? styles.up : r.change < 0 ? styles.down : ''}`}>{r.change > 0 ? `+${r.change}` : r.change || '—'}</td>
                      <td className={styles.num}>
                        <b>{r.next}</b>
                      </td>
                      <td>{r.change ? REASON[r.reason] : '—'}</td>
                      <td className={styles.num}>{r.cost !== undefined && r.cost !== r.costBefore ? `${r.costBefore === null ? '—' : formatINR(r.costBefore)} → ${formatINR(r.cost)}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {changed.length > 300 && <p className={styles.hint}>Showing the first 300 of {changed.length} changes.</p>}
            </div>
          )}

          <div className={styles.row} style={{ marginTop: 16 }}>
            <Button type="button" onClick={apply} disabled={pending || errors.length > 0 || changed.length === 0}>
              {pending ? 'Working…' : `3. Apply ${changed.length} change${changed.length === 1 ? '' : 's'}`}
            </Button>
            <Button type="button" variant="secondary" onClick={reset} disabled={pending}>
              Start over
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
