'use server';

import { revalidatePath } from 'next/cache';
import { guardAction, isDenied } from '@/server/admin/guard';
import { revalidateCatalog } from '@/server/catalog/revalidate';
import { adjustStock, setCostPrice } from '@/server/inventory/inventory';
import { applyStockCsv, previewStockCsv, type BulkApply, type BulkPreview } from '@/server/inventory/bulk';

export type InvState = { ok?: boolean; message?: string; field?: string; at?: number };

const str = (fd: FormData, k: string) => (typeof fd.get(k) === 'string' ? (fd.get(k) as string) : undefined);

function refresh(variantId?: string) {
  revalidatePath('/admin/inventory');
  if (variantId) revalidatePath(`/admin/inventory/${variantId}`);
  revalidateCatalog(); // storefront availability ("Only 3 left", sold out)
}

export async function adjustStockAction(_prev: InvState, fd: FormData): Promise<InvState> {
  const user = await guardAction('inventory.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const variantId = str(fd, 'variantId');
  const r = await adjustStock(user, { variantId, direction: str(fd, 'direction'), quantity: str(fd, 'quantity'), reason: str(fd, 'reason'), note: str(fd, 'note') });
  if (r.ok) refresh(variantId);
  return { ok: r.ok, message: r.message, field: r.ok ? undefined : r.field, at: Date.now() };
}

export async function setCostAction(_prev: InvState, fd: FormData): Promise<InvState> {
  const user = await guardAction('inventory.manage');
  if (isDenied(user)) return { ...user, at: Date.now() };
  const variantId = str(fd, 'variantId');
  const r = await setCostPrice(user, { variantId, cost: str(fd, 'cost') ?? '' });
  if (r.ok) revalidatePath(`/admin/inventory/${variantId}`);
  return { ...r, at: Date.now() };
}

const tooBig = (text: string | undefined) => !text || text.length > 600_000;

export async function previewCsvAction(text: string): Promise<BulkPreview | { ok: false; fileError: string; rows: []; errors: []; changes: 0 }> {
  const user = await guardAction('inventory.manage');
  if (isDenied(user)) return { ok: false, fileError: user.message, rows: [], errors: [], changes: 0 };
  if (typeof text !== 'string' || tooBig(text)) return { ok: false, fileError: 'Choose a CSV file under 512 KB.', rows: [], errors: [], changes: 0 };
  return previewStockCsv(text);
}

export async function applyCsvAction(text: string): Promise<BulkApply> {
  const user = await guardAction('inventory.manage');
  if (isDenied(user)) return { ok: false, message: user.message, errors: [] };
  if (typeof text !== 'string' || tooBig(text)) return { ok: false, message: 'Choose a CSV file under 512 KB.', errors: [] };
  const r = await applyStockCsv(user, text);
  if (r.ok) refresh();
  return r;
}
