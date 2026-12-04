'use client';

import { useRef, useState } from 'react';
import { cmToInches, type SizeGuideTable } from '@/lib/catalog/size-units';
import styles from './product.module.css';

/** "Size guide" button and its modal: the measurement table in cm or inches, plus how to measure. */
export function SizeGuideModal({ guide }: { guide: { name: string; table: SizeGuideTable } }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [unit, setUnit] = useState<'cm' | 'in'>('cm');
  const { columns, rows } = guide.table;

  return (
    <>
      <button type="button" className={styles.linkButton} onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
        Size guide
      </button>
      <dialog
        ref={dialog}
        className={styles.modal}
        aria-labelledby="size-guide-title"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close(); // click on the backdrop
        }}
      >
        <div className={styles.modalHead}>
          <h2 id="size-guide-title">Size guide</h2>
          <button type="button" className={styles.close} onClick={() => dialog.current?.close()} aria-label="Close size guide">
            ×
          </button>
        </div>
        <div className={styles.modalBody}>
          <div className={styles.unitToggle} role="group" aria-label="Units">
            <button type="button" aria-pressed={unit === 'cm'} onClick={() => setUnit('cm')}>
              cm
            </button>
            <button type="button" aria-pressed={unit === 'in'} onClick={() => setUnit('in')}>
              inches
            </button>
          </div>
          <div className={styles.tableWrap} tabIndex={0} aria-label={`${guide.name}, measurements in ${unit === 'cm' ? 'centimetres' : 'inches'}`}>
            <table className={styles.table}>
              <thead>
                <tr>
                  {columns.map((c, i) => (
                    <th key={c} scope="col">
                      {c}
                      {i > 0 ? ` (${unit})` : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row[0]}>
                    {row.map((cell, i) =>
                      i === 0 ? (
                        <th key={i} scope="row">
                          {cell}
                        </th>
                      ) : (
                        <td key={i}>{cell ? (unit === 'cm' ? cell : cmToInches(cell)) : '–'}</td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <p className={styles.boxTitle} style={{ marginBottom: 8 }}>
              How to measure
            </p>
            <ul className={styles.measure}>
              <li>
                <b>Chest:</b> around the fullest part of your chest, under the arms, keeping the tape level.
              </li>
              <li>
                <b>Waist:</b> around your natural waistline, where you usually wear your trousers.
              </li>
              <li>
                <b>Length:</b> from the highest point of the shoulder down to the hem.
              </li>
              <li>Measure over a thin T-shirt. Between two sizes? Pick the larger one for a relaxed fit.</li>
            </ul>
          </div>
        </div>
      </dialog>
    </>
  );
}
