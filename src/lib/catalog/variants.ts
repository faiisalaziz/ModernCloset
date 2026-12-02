// Variant matrix logic shared by the admin variant builder (browser) and the server.
import { buildSku } from './sku';

/** One row in the variant builder. Money and stock are kept as typed text until saved. */
export type VariantDraft = {
  /** Present for variants already saved. */
  id?: string;
  colorId: string;
  size: string;
  sku: string;
  mrp: string; // rupees as typed
  price: string; // rupees as typed
  stock: string; // as typed
  /** Stock when the form was loaded; the server applies (stock - originalStock) as a change. */
  originalStock: number;
  isActive: boolean;
  /** Saved variants that appear in an order (can't be deleted, only deactivated). */
  ordered?: boolean;
};

export type MatrixInput = {
  colors: { id: string; name: string }[];
  sizes: string[];
  existing: VariantDraft[];
  defaults: { mrp: string; price: string };
  sku: { brand: string; category: string; number: number };
};

export const variantKey = (v: { colorId: string; size: string }) => `${v.colorId}::${v.size.trim().toUpperCase()}`;

/**
 * Builds the size × colour matrix. Rows that already exist keep their values;
 * new combinations get the default prices, 0 stock and a generated SKU.
 * Existing rows that are no longer in the matrix come back in `removed`.
 */
export function buildMatrix({ colors, sizes, existing, defaults, sku }: MatrixInput) {
  const byKey = new Map(existing.map((v) => [variantKey(v), v]));
  const uniqueSizes = [...new Map(sizes.map((s) => [s.trim().toUpperCase(), s.trim()])).values()].filter(Boolean);

  const variants: VariantDraft[] = [];
  const wanted = new Set<string>();
  for (const color of colors) {
    for (const size of uniqueSizes) {
      const key = variantKey({ colorId: color.id, size });
      wanted.add(key);
      variants.push(
        byKey.get(key) ?? {
          colorId: color.id,
          size,
          sku: buildSku({ brand: sku.brand, category: sku.category, color: color.name, size, number: sku.number }),
          mrp: defaults.mrp,
          price: defaults.price,
          stock: '0',
          originalStock: 0,
          isActive: true,
        },
      );
    }
  }
  const removed = existing.filter((v) => !wanted.has(variantKey(v)));
  return { variants, removed };
}

/** What happens to a variant the admin removes from the matrix. */
export function removalOutcome(v: Pick<VariantDraft, 'id' | 'originalStock' | 'ordered'>): 'drop' | 'delete' | 'deactivate' {
  if (!v.id) return 'drop'; // never saved
  if (v.ordered || v.originalStock > 0) return 'deactivate';
  return 'delete';
}
