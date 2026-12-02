// What a shopper may know about stock, worked out on the server and sent to the product page.
// Exact stock is never sent: only "in stock", "only N left" (N ≤ 5) or "sold out".

/** At or below this many free units the page shows "Only N left". */
export const LOW_STOCK_MAX = 5;

export type Stock = { state: 'in' } | { state: 'low'; left: number } | { state: 'out' };

/** Free units = stock not held by unpaid orders. */
export function freeUnits(v: { stock: number; reservedStock: number }): number {
  return Math.max(0, v.stock - v.reservedStock);
}

export function stockOf(free: number): Stock {
  if (free <= 0) return { state: 'out' };
  if (free <= LOW_STOCK_MAX) return { state: 'low', left: free };
  return { state: 'in' };
}

/** "Only 3 left" for 1–5 free units, otherwise null. */
export function lowStockLabel(stock: Stock): string | null {
  return stock.state === 'low' ? `Only ${stock.left} left` : null;
}

export type PublicVariant = {
  id: string;
  size: string;
  colorId: string;
  price: number;
  mrp: number;
  stock: Stock;
};

export type PublicColor = { id: string; name: string; hex: string; soldOut: boolean };

/** Turns database variants into what the browser may see (inactive variants dropped). */
export function toPublicVariants(
  variants: { id: string; size: string; colorId: string; price: number; mrp: number; stock: number; reservedStock: number; isActive: boolean }[],
): PublicVariant[] {
  return variants
    .filter((v) => v.isActive)
    .map((v) => ({ id: v.id, size: v.size, colorId: v.colorId, price: v.price, mrp: v.mrp, stock: stockOf(freeUnits(v)) }));
}

export type SizeOption = { size: string; variant: PublicVariant | null; available: boolean; label: string | null };

/**
 * Sizes for one colour, in the product's size order. Sizes this colour doesn't come in, or that
 * are sold out, are listed but not selectable (shown crossed out).
 */
export function sizeOptions(variants: PublicVariant[], colorId: string | null, sizeOrder: string[]): SizeOption[] {
  return sizeOrder.map((size) => {
    const variant = variants.find((v) => v.size === size && v.colorId === colorId) ?? null;
    const available = !!variant && variant.stock.state !== 'out';
    return { size, variant, available, label: variant ? lowStockLabel(variant.stock) : null };
  });
}

export function isSoldOut(variants: PublicVariant[]): boolean {
  return variants.every((v) => v.stock.state === 'out');
}

/** First colour that still has something in stock (or the first colour when all are sold out). */
export function defaultColorId(colors: PublicColor[]): string | null {
  return (colors.find((c) => !c.soldOut) ?? colors[0])?.id ?? null;
}

/**
 * Size to pre-select: only when there is exactly one size (accessories, "One size") and it's available.
 * Otherwise the shopper must choose.
 */
export function defaultSize(options: SizeOption[]): string | null {
  return options.length === 1 && options[0]!.available ? options[0]!.size : null;
}

/** Price shown before a size is chosen: the cheapest variant of the colour (in stock first). */
export function displayPrice(variants: PublicVariant[], colorId: string | null, size: string | null): { price: number; mrp: number; from: boolean } | null {
  const ofColor = variants.filter((v) => v.colorId === colorId);
  const chosen = size ? ofColor.find((v) => v.size === size) : undefined;
  if (chosen) return { price: chosen.price, mrp: chosen.mrp, from: false };
  const pool = ofColor.filter((v) => v.stock.state !== 'out');
  const list = pool.length ? pool : ofColor.length ? ofColor : variants;
  if (!list.length) return null;
  const cheapest = list.reduce((a, b) => (b.price < a.price ? b : a));
  return { price: cheapest.price, mrp: cheapest.mrp, from: new Set(list.map((v) => v.price)).size > 1 };
}
