'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { useUnsavedChanges } from '@/components/admin/useUnsavedChanges';
import styles from '../manage.module.css';
import { createColorAction, deleteColorAction, updateColorAction } from './actions';

type Item = { id: string; name: string; hex: string; variants: number; images: number };
type Draft = Item & { savedName: string; savedHex: string; error?: string };

const HEX = /^#?[0-9a-fA-F]{6}$/;
const normHex = (h: string) => `#${h.replace('#', '').toLowerCase()}`;
const firstError = (r: { errors?: Record<string, string>; message?: string }) => r.message ?? Object.values(r.errors ?? {})[0] ?? 'Something went wrong.';

export function ColorManager({ initial }: { initial: Item[] }) {
  const toast = useToast();
  const router = useRouter();
  const [rows, setRows] = useState<Draft[]>(initial.map((c) => ({ ...c, savedName: c.name, savedHex: c.hex })));
  const [added, setAdded] = useState({ name: '', hex: '#1d1d1b', error: '' });
  const [busy, setBusy] = useState<string | null>(null);

  const isDirty = (r: Draft) => r.name !== r.savedName || normHex(r.hex) !== r.savedHex;
  useUnsavedChanges(rows.some(isDirty) || Boolean(added.name.trim()));
  const patch = (id: string, p: Partial<Draft>) => setRows((list) => list.map((r) => (r.id === id ? { ...r, ...p, error: undefined } : r)));

  async function save(r: Draft) {
    if (!HEX.test(r.hex)) return patch(r.id, { error: 'Hex must look like #1F2A44.' });
    setBusy(r.id);
    const res = await updateColorAction(r.id, r.name, r.hex);
    setBusy(null);
    if (!res.ok) return setRows((list) => list.map((x) => (x.id === r.id ? { ...x, error: firstError(res) } : x)));
    setRows((list) => list.map((x) => (x.id === r.id ? { ...x, name: res.color.name, hex: res.color.hex, savedName: res.color.name, savedHex: res.color.hex } : x)));
    toast.show(`Saved ${res.color.name}.`);
  }

  async function add() {
    setBusy('new');
    const res = await createColorAction(added.name, added.hex);
    setBusy(null);
    if (!res.ok) return setAdded((a) => ({ ...a, error: firstError(res) }));
    toast.show(`Added ${res.color.name}.`);
    setAdded({ name: '', hex: '#1d1d1b', error: '' });
    router.refresh();
  }

  async function remove(r: Draft) {
    const res = await deleteColorAction(r.id);
    if (!res.ok) throw new Error(res.message);
    toast.show(`Deleted ${r.name}.`);
    router.refresh();
  }

  return (
    <div className={styles.stack}>
      <section className={styles.panel} aria-labelledby="add-color">
        <h2 id="add-color">Add a colour</h2>
        <div className={styles.colorRow}>
          <input type="color" aria-label="New colour" value={HEX.test(added.hex) ? normHex(added.hex) : '#000000'} onChange={(e) => setAdded((a) => ({ ...a, hex: e.target.value, error: '' }))} />
          <input type="text" placeholder="Name, e.g. Mustard" aria-label="New colour name" maxLength={40} value={added.name} onChange={(e) => setAdded((a) => ({ ...a, name: e.target.value, error: '' }))} aria-invalid={added.error ? true : undefined} />
          <input type="text" className={styles.hexInput} aria-label="New colour hex code" maxLength={7} value={added.hex} onChange={(e) => setAdded((a) => ({ ...a, hex: e.target.value, error: '' }))} />
          <Button type="button" onClick={add} disabled={!added.name.trim() || busy === 'new'}>
            {busy === 'new' ? 'Adding…' : 'Add'}
          </Button>
          <span />
          {added.error && <p className={styles.rowError}>{added.error}</p>}
        </div>
      </section>

      <section className={styles.panel} aria-labelledby="palette">
        <h2 id="palette">Palette ({rows.length})</h2>
        <div className={styles.colorList}>
          {rows.map((r) => (
            <div key={r.id} className={styles.colorRow}>
              <input type="color" aria-label={`${r.savedName} colour`} value={HEX.test(r.hex) ? normHex(r.hex) : '#000000'} onChange={(e) => patch(r.id, { hex: e.target.value })} />
              <span style={{ display: 'grid', gap: 2 }}>
                <input type="text" aria-label={`${r.savedName} name`} maxLength={40} value={r.name} onChange={(e) => patch(r.id, { name: e.target.value })} aria-invalid={r.error ? true : undefined} />
                <span className={styles.muted}>
                  {r.variants} variant{r.variants === 1 ? '' : 's'}
                  {r.images ? ` · ${r.images} image${r.images === 1 ? '' : 's'}` : ''}
                </span>
              </span>
              <input type="text" className={styles.hexInput} aria-label={`${r.savedName} hex code`} maxLength={7} value={r.hex} onChange={(e) => patch(r.id, { hex: e.target.value })} />
              <Button type="button" variant={isDirty(r) ? 'primary' : 'secondary'} onClick={() => save(r)} disabled={!isDirty(r) || busy === r.id}>
                {busy === r.id ? 'Saving…' : 'Save'}
              </Button>
              <ConfirmDialog
                title={`Delete ${r.savedName}?`}
                tone="danger"
                confirmLabel="Delete"
                description={r.variants ? `It’s used by ${r.variants} variant${r.variants === 1 ? '' : 's'}, so it can’t be deleted.` : 'Images tagged with this colour will show for all colours instead.'}
                onConfirm={() => remove(r)}
                trigger={(open) => (
                  <button type="button" className={styles.iconButton} onClick={open} aria-label={`Delete ${r.savedName}`}>
                    🗑
                  </button>
                )}
              />
              {r.error && <p className={styles.rowError}>{r.error}</p>}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
