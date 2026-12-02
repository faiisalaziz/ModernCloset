'use client';

import { useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { buildMatrix, removalOutcome, variantKey, type VariantDraft } from '@/lib/catalog/variants';
import { discountPercent, rupeesToPaise } from '@/lib/money';
import { createColorAction } from './actions';
import styles from './products.module.css';

export type ColorOption = { id: string; name: string; hex: string };

type Props = {
  variants: VariantDraft[];
  onChange: (variants: VariantDraft[]) => void;
  colors: ColorOption[];
  onColorsChange: (colors: ColorOption[]) => void;
  sizeGroups: { name: string; sizes: string[] }[];
  defaults: { mrp: string; price: string };
  sku: { brand: string; category: string; number: number };
  errors: Record<string, string>;
};

const OUTCOME_TEXT = { drop: 'removed', delete: 'deleted', deactivate: 'deactivated (it has stock or history)' } as const;

export function VariantBuilder({ variants, onChange, colors, onColorsChange, sizeGroups, defaults, sku, errors }: Props) {
  const toast = useToast();
  const [selectedColors, setSelectedColors] = useState<string[]>(() => [...new Set(variants.map((v) => v.colorId))]);
  const [selectedSizes, setSelectedSizes] = useState<string[]>(() => [...new Set(variants.map((v) => v.size))]);
  const [customSize, setCustomSize] = useState('');
  const [newColor, setNewColor] = useState({ name: '', hex: '#1d1d1b', error: '' });
  const [pendingRemoval, setPendingRemoval] = useState<VariantDraft[] | null>(null);
  const [pendingNext, setPendingNext] = useState<VariantDraft[] | null>(null);

  const colorById = new Map(colors.map((c) => [c.id, c]));
  const allSizes = [...new Set([...sizeGroups.flatMap((g) => g.sizes), ...selectedSizes])];
  const extraSizes = allSizes.filter((s) => !sizeGroups.some((g) => g.sizes.includes(s)));

  const toggle = (list: string[], item: string) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

  function generate() {
    if (!selectedColors.length || !selectedSizes.length) {
      toast.show('Pick at least one colour and one size.', 'error');
      return;
    }
    const sizeOrder = allSizes.filter((s) => selectedSizes.includes(s));
    const { variants: next, removed } = buildMatrix({
      colors: selectedColors.map((id) => ({ id, name: colorById.get(id)?.name ?? id })),
      sizes: sizeOrder,
      existing: variants,
      defaults,
      sku,
    });
    if (removed.length) {
      setPendingRemoval(removed);
      setPendingNext(next);
    } else {
      onChange(next);
      toast.show(`${next.length} variant${next.length === 1 ? '' : 's'} ready. Fill in prices and stock, then save.`);
    }
  }

  function update(i: number, patch: Partial<VariantDraft>) {
    onChange(variants.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  }

  function removeRow(i: number) {
    const v = variants[i]!;
    setPendingRemoval([v]);
    setPendingNext(variants.filter((_, j) => j !== i));
  }

  async function addColor() {
    const result = await createColorAction(newColor.name, newColor.hex);
    if (!result.ok) {
      const errors = 'errors' in result ? result.errors : undefined;
      const message = ('message' in result && result.message) || Object.values(errors ?? {})[0] || 'Could not add the colour.';
      setNewColor((c) => ({ ...c, error: message }));
      return;
    }
    onColorsChange([...colors, result.color].sort((a, b) => a.name.localeCompare(b.name)));
    setSelectedColors((s) => [...s, result.color.id]);
    setNewColor({ name: '', hex: '#1d1d1b', error: '' });
    toast.show(`Added ${result.color.name}.`);
  }

  function applyDefaults() {
    if (!defaults.mrp && !defaults.price) {
      toast.show('Fill in the pricing defaults first.', 'error');
      return;
    }
    onChange(variants.map((v) => ({ ...v, mrp: defaults.mrp || v.mrp, price: defaults.price || v.price })));
  }

  const err = (i: number, field: string) => errors[`variants.${i}.${field}`];

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div>
        <p className={styles.groupLabel}>Colours</p>
        <div className={styles.chips}>
          {colors.map((c) => (
            <button key={c.id} type="button" className={styles.chip} aria-pressed={selectedColors.includes(c.id)} onClick={() => setSelectedColors((s) => toggle(s, c.id))}>
              <span className={styles.swatch} style={{ background: c.hex }} />
              {c.name}
            </button>
          ))}
        </div>
        <div className={styles.inline} style={{ marginTop: 10 }}>
          <input
            className={styles.small}
            style={{ padding: '6px 10px', border: '1.5px solid var(--stone)', borderRadius: 10 }}
            placeholder="New colour name"
            aria-label="New colour name"
            value={newColor.name}
            maxLength={40}
            onChange={(e) => setNewColor((c) => ({ ...c, name: e.target.value, error: '' }))}
          />
          <input type="color" aria-label="New colour" value={newColor.hex} onChange={(e) => setNewColor((c) => ({ ...c, hex: e.target.value }))} />
          <Button type="button" variant="secondary" onClick={addColor} disabled={!newColor.name.trim()}>
            Add colour
          </Button>
          {newColor.error && <span className={styles.cellError}>{newColor.error}</span>}
        </div>
      </div>

      <div>
        {sizeGroups.map((g) => (
          <div key={g.name}>
            <p className={styles.groupLabel}>{g.name}</p>
            <div className={styles.chips}>
              {g.sizes.map((s) => (
                <button key={s} type="button" className={styles.chip} aria-pressed={selectedSizes.includes(s)} onClick={() => setSelectedSizes((x) => toggle(x, s))}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        ))}
        {extraSizes.length > 0 && (
          <>
            <p className={styles.groupLabel}>Other sizes</p>
            <div className={styles.chips}>
              {extraSizes.map((s) => (
                <button key={s} type="button" className={styles.chip} aria-pressed={selectedSizes.includes(s)} onClick={() => setSelectedSizes((x) => toggle(x, s))}>
                  {s}
                </button>
              ))}
            </div>
          </>
        )}
        <div className={styles.inline} style={{ marginTop: 10 }}>
          <input
            className={styles.small}
            style={{ padding: '6px 10px', border: '1.5px solid var(--stone)', borderRadius: 10, maxWidth: 160 }}
            placeholder="Add a size, e.g. 42R"
            aria-label="Add a size"
            value={customSize}
            maxLength={12}
            onChange={(e) => setCustomSize(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const s = customSize.trim();
                if (s && !selectedSizes.includes(s)) setSelectedSizes((x) => [...x, s]);
                setCustomSize('');
              }
            }}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={!customSize.trim()}
            onClick={() => {
              const s = customSize.trim();
              if (s && !selectedSizes.includes(s)) setSelectedSizes((x) => [...x, s]);
              setCustomSize('');
            }}
          >
            Add size
          </Button>
        </div>
      </div>

      <div className={styles.inline}>
        <Button type="button" onClick={generate}>
          {variants.length ? 'Update variants' : 'Generate variants'}
        </Button>
        {variants.length > 0 && (
          <Button type="button" variant="secondary" onClick={applyDefaults}>
            Apply default prices to all
          </Button>
        )}
      </div>

      {variants.length > 0 && (
        <div className={styles.variantTableWrap}>
          <table className={styles.variantTable}>
            <caption className="visually-hidden">Variants</caption>
            <thead>
              <tr>
                <th scope="col">Colour / size</th>
                <th scope="col">SKU</th>
                <th scope="col">MRP ₹</th>
                <th scope="col">Price ₹</th>
                <th scope="col">Off</th>
                <th scope="col">Stock</th>
                <th scope="col">Active</th>
                <th scope="col">
                  <span className="visually-hidden">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {variants.map((v, i) => {
                const color = colorById.get(v.colorId);
                const mrp = rupeesToPaise(v.mrp);
                const price = rupeesToPaise(v.price);
                const off = discountPercent(mrp, price);
                const priceTooHigh = mrp !== null && price !== null && price > mrp;
                const stock = Number(v.stock);
                const delta = Number.isInteger(stock) ? stock - v.originalStock : 0;
                const label = `${color?.name ?? 'Colour'} ${v.size}`;
                return (
                  <tr key={variantKey(v)} data-inactive={!v.isActive || undefined}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span className={styles.swatch} style={{ background: color?.hex }} />
                        {color?.name} · <b>{v.size}</b>
                      </span>
                      {err(i, 'size') && <span className={styles.cellError}>{err(i, 'size')}</span>}
                    </td>
                    <td>
                      <input className={styles.skuInput} value={v.sku} aria-label={`SKU for ${label}`} aria-invalid={err(i, 'sku') ? true : undefined} maxLength={40} onChange={(e) => update(i, { sku: e.target.value.toUpperCase() })} />
                      {err(i, 'sku') && <span className={styles.cellError}>{err(i, 'sku')}</span>}
                    </td>
                    <td>
                      <input inputMode="decimal" value={v.mrp} aria-label={`MRP for ${label}`} aria-invalid={err(i, 'mrp') ? true : undefined} onChange={(e) => update(i, { mrp: e.target.value })} />
                      {err(i, 'mrp') && <span className={styles.cellError}>{err(i, 'mrp')}</span>}
                    </td>
                    <td>
                      <input inputMode="decimal" value={v.price} aria-label={`Price for ${label}`} aria-invalid={err(i, 'price') || priceTooHigh ? true : undefined} onChange={(e) => update(i, { price: e.target.value })} />
                      {(err(i, 'price') || priceTooHigh) && <span className={styles.cellError}>{err(i, 'price') ?? 'Above MRP'}</span>}
                    </td>
                    <td>{off !== null ? <span className={styles.discount}>{off}%</span> : <span className={styles.sub}>—</span>}</td>
                    <td>
                      <input
                        inputMode="numeric"
                        value={v.stock}
                        style={{ minWidth: 70 }}
                        aria-label={`Stock for ${label}`}
                        aria-invalid={err(i, 'stock') || stock < 0 ? true : undefined}
                        onChange={(e) => update(i, { stock: e.target.value.replace(/[^\d-]/g, '') })}
                      />
                      {delta !== 0 && v.id && <span className={styles.delta}>{delta > 0 ? `+${delta}` : delta} on save</span>}
                      {err(i, 'stock') && <span className={styles.cellError}>{err(i, 'stock')}</span>}
                    </td>
                    <td>
                      <input type="checkbox" checked={v.isActive} aria-label={`${label} active`} onChange={(e) => update(i, { isActive: e.target.checked })} />
                    </td>
                    <td>
                      <button type="button" className={styles.iconButton} onClick={() => removeRow(i)} aria-label={`Remove ${label}`}>
                        ×
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pendingRemoval && (
        <ConfirmDialog
          open
          onOpenChange={(o) => {
            if (!o) {
              setPendingRemoval(null);
              setPendingNext(null);
            }
          }}
          title={`Remove ${pendingRemoval.length} variant${pendingRemoval.length === 1 ? '' : 's'}?`}
          tone="danger"
          confirmLabel="Remove"
          description={
            <>
              When you save:
              <ul className={styles.warnList}>
                {pendingRemoval.map((v) => (
                  <li key={variantKey(v)}>
                    {colorById.get(v.colorId)?.name} {v.size} ({v.sku}): {OUTCOME_TEXT[removalOutcome(v)]}
                    {v.originalStock > 0 ? `, ${v.originalStock} in stock` : ''}
                  </li>
                ))}
              </ul>
            </>
          }
          onConfirm={() => {
            const next = pendingNext ?? variants;
            onChange(next);
            // Un-tick sizes that no longer have any variant.
            setSelectedSizes((s) => s.filter((x) => next.some((v) => v.size === x) || !pendingRemoval.some((r) => r.size === x)));
          }}
        />
      )}
    </div>
  );
}
