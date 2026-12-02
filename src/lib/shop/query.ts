// Shop filters and sort live in the URL so pages are shareable and the back button works.
// Shared by the server (to query) and the browser (to build links). Bad values are dropped, never errors:
// a mangled shared link still shows a sensible page.

import { rupeesToPaise, paiseToRupeesInput } from '@/lib/money';

export const PAGE_SIZE = 24;
export const MAX_PAGE = 20; // "Load more" shows pages 1..page together, so cap the rows one request can ask for.

export const SORTS = ['newest', 'price_asc', 'price_desc', 'relevance'] as const;
export type ShopSort = (typeof SORTS)[number];
export const SORT_LABELS: Record<ShopSort, string> = {
  relevance: 'Best match',
  newest: 'Newest',
  price_asc: 'Price: low to high',
  price_desc: 'Price: high to low',
};

export const SHOP_TAGS = ['NEW', 'BESTSELLER', 'LIMITED'] as const;
export type ShopTag = (typeof SHOP_TAGS)[number];
export const TAG_LABELS: Record<ShopTag, string> = { NEW: 'New', BESTSELLER: 'Bestseller', LIMITED: 'Limited' };

export type ShopQuery = {
  /** Search text (search page only). */
  q: string;
  /** Category slug (search page only; category pages use the path). */
  category: string | null;
  sizes: string[];
  /** Lower-case colour names. */
  colors: string[];
  /** Paise. */
  min: number | null;
  max: number | null;
  tags: ShopTag[];
  inStock: boolean;
  sort: ShopSort;
  page: number;
};

type Raw = Record<string, string | string[] | undefined> | URLSearchParams;

function all(raw: Raw, key: string): string[] {
  if (raw instanceof URLSearchParams) return raw.getAll(key);
  const v = raw[key];
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
}
const first = (raw: Raw, key: string) => all(raw, key)[0];

/** Values may arrive repeated (?size=M&size=L) or comma-separated (?size=M,L). */
function list(raw: Raw, key: string, max: number, maxLen: number): string[] {
  const out: string[] = [];
  for (const v of all(raw, key)) {
    for (const part of v.split(',')) {
      const t = part.trim();
      if (t && t.length <= maxLen && !out.includes(t)) out.push(t);
    }
  }
  return out.slice(0, max);
}

const SLUG_RE = /^[a-z0-9-]{1,80}$/;

export function parseShopQuery(raw: Raw, opts: { search?: boolean } = {}): ShopQuery {
  const q = (first(raw, 'q') ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const category = (first(raw, 'category') ?? '').toLowerCase();

  let min = rupeesToPaise(first(raw, 'min') || null);
  let max = rupeesToPaise(first(raw, 'max') || null);
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  if (min === 0) min = null;

  const tags = list(raw, 'tag', 3, 20)
    .map((t) => t.toUpperCase())
    .filter((t): t is ShopTag => (SHOP_TAGS as readonly string[]).includes(t));

  const sortRaw = first(raw, 'sort') as ShopSort | undefined;
  const searching = Boolean(opts.search && q);
  const defaultSort: ShopSort = searching ? 'relevance' : 'newest';
  let sort: ShopSort = sortRaw && (SORTS as readonly string[]).includes(sortRaw) ? sortRaw : defaultSort;
  if (sort === 'relevance' && !searching) sort = 'newest';

  const pageNum = Number(first(raw, 'page'));
  const page = Number.isInteger(pageNum) && pageNum >= 1 ? Math.min(pageNum, MAX_PAGE) : 1;

  const inStockRaw = first(raw, 'instock');

  return {
    q: opts.search ? q : '',
    category: opts.search && SLUG_RE.test(category) ? category : null,
    sizes: list(raw, 'size', 20, 20),
    colors: list(raw, 'color', 20, 40).map((c) => c.toLowerCase()),
    min,
    max,
    tags,
    inStock: inStockRaw === '1' || inStockRaw === 'true' || inStockRaw === 'on',
    sort,
    page,
  };
}

/** Number of filters the shopper turned on (for the "Filters (3)" button). Sort, search text and paging don't count. */
export function activeFilterCount(q: ShopQuery): number {
  return q.sizes.length + q.colors.length + q.tags.length + (q.min !== null || q.max !== null ? 1 : 0) + (q.inStock ? 1 : 0) + (q.category ? 1 : 0);
}

/**
 * Query string in a fixed order with defaults left out, so the same filters always give the same URL.
 * Changing a filter resets to page 1 unless `page` is given.
 */
export function shopSearchParams(q: ShopQuery, patch: Partial<ShopQuery> = {}): URLSearchParams {
  const next = { ...q, page: 1, ...patch };
  const p = new URLSearchParams();
  if (next.q) p.set('q', next.q);
  if (next.category) p.set('category', next.category);
  for (const s of next.sizes) p.append('size', s);
  for (const c of next.colors) p.append('color', c);
  if (next.min !== null) p.set('min', paiseToRupeesInput(next.min));
  if (next.max !== null) p.set('max', paiseToRupeesInput(next.max));
  for (const t of next.tags) p.append('tag', t.toLowerCase());
  if (next.inStock) p.set('instock', '1');
  const defaultSort: ShopSort = next.q ? 'relevance' : 'newest';
  if (next.sort !== defaultSort) p.set('sort', next.sort);
  if (next.page > 1) p.set('page', String(next.page));
  return p;
}

export function shopHref(basePath: string, q: ShopQuery, patch: Partial<ShopQuery> = {}): string {
  const s = shopSearchParams(q, patch).toString();
  return s ? `${basePath}?${s}` : basePath;
}

/**
 * True when the filter form left blank fields in the URL (?min=&max=). Pages redirect those to
 * the tidy URL so shared links stay short and one set of filters has one address.
 */
export function hasBlankParams(raw: Record<string, string | string[] | undefined>): boolean {
  return Object.values(raw).some((v) => (Array.isArray(v) ? v.some((x) => x.trim() === '') : v !== undefined && v.trim() === ''));
}

/** Same filters, nothing selected (keeps the search text). */
export function clearedQuery(q: ShopQuery): ShopQuery {
  return { ...q, category: null, sizes: [], colors: [], min: null, max: null, tags: [], inStock: false, page: 1 };
}

/** Removable chips for the active filters, each with the link that removes it. */
export function activeFilterChips(basePath: string, q: ShopQuery, labels: { category?: string } = {}) {
  const chips: { label: string; href: string }[] = [];
  if (q.category) chips.push({ label: labels.category ?? q.category, href: shopHref(basePath, q, { category: null }) });
  for (const s of q.sizes) chips.push({ label: `Size ${s}`, href: shopHref(basePath, q, { sizes: q.sizes.filter((x) => x !== s) }) });
  for (const c of q.colors) chips.push({ label: c.charAt(0).toUpperCase() + c.slice(1), href: shopHref(basePath, q, { colors: q.colors.filter((x) => x !== c) }) });
  if (q.min !== null || q.max !== null) {
    const from = q.min !== null ? `₹${paiseToRupeesInput(q.min)}` : '₹0';
    const label = q.max !== null ? `${from} – ₹${paiseToRupeesInput(q.max)}` : `${from}+`;
    chips.push({ label, href: shopHref(basePath, q, { min: null, max: null }) });
  }
  for (const t of q.tags) chips.push({ label: TAG_LABELS[t], href: shopHref(basePath, q, { tags: q.tags.filter((x) => x !== t) }) });
  if (q.inStock) chips.push({ label: 'In stock', href: shopHref(basePath, q, { inStock: false }) });
  return chips;
}

const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', 'FREE', 'ONE SIZE'];

/** XS, S, M, L, XL… first, then numeric sizes (28, 30, 32…), then anything else alphabetically. */
export function sortSizes(sizes: string[]): string[] {
  const rank = (s: string) => {
    const i = SIZE_ORDER.indexOf(s.toUpperCase());
    if (i >= 0) return [0, i] as const;
    const n = parseFloat(s);
    if (Number.isFinite(n)) return [1, n] as const;
    return [2, 0] as const;
  };
  return [...new Set(sizes)].sort((a, b) => {
    const [ga, va] = rank(a);
    const [gb, vb] = rank(b);
    return ga - gb || va - vb || a.localeCompare(b);
  });
}

/** Search words used for matching: lower-case, 2+ characters, at most 5. */
export function searchWords(q: string): string[] {
  return [...new Set(q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2))].slice(0, 5);
}
