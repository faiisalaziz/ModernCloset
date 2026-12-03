// Website stock tools: the inventory list, manual adjustments (with reason), cost prices and the
// movement history. Stock only ever changes by an increment under a row lock, never below what unpaid
// orders hold, and every change writes a StockMovement and an audit entry in the same transaction.

import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { rupeesToPaise } from '@/lib/money';
import { logAudit } from '@/server/audit';
import type { CurrentUser } from '@/server/auth/session';

type Tx = Prisma.TransactionClient;
type Actor = Pick<CurrentUser, 'id'>;

export const ADJUST_REASONS = ['RESTOCK', 'DAMAGED', 'CORRECTION', 'TRANSFER'] as const;
export type AdjustReason = (typeof ADJUST_REASONS)[number];
export const REASON_LABELS: Record<string, string> = {
  RESTOCK: 'Restock',
  DAMAGED: 'Damaged',
  CORRECTION: 'Correction',
  TRANSFER: 'Store transfer',
  SALE: 'Sale',
  RETURN: 'Returned / cancelled',
  ADJUSTMENT: 'Product form edit',
  RESERVE: 'Held for unpaid order',
  RELEASE: 'Hold released',
};

/** Which way each reason may move stock (restock only adds, damaged only removes). */
export function reasonAllows(reason: AdjustReason, change: number): boolean {
  if (change === 0) return false;
  if (reason === 'RESTOCK') return change > 0;
  if (reason === 'DAMAGED') return change < 0;
  return true;
}

// ───────── List ─────────

export const INVENTORY_PAGE_SIZE = 50;
const SORTS = ['product', 'sku', 'stock', 'available'] as const;

const listSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  filter: z.enum(['low', 'out']).optional().catch(undefined),
  categoryId: z.string().trim().max(40).optional().catch(undefined),
  sort: z.enum(SORTS).catch('product'),
  dir: z.enum(['asc', 'desc']).catch('asc'),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type InventoryQuery = z.infer<typeof listSchema>;

export function parseInventoryQuery(raw: Record<string, string | string[] | undefined>): InventoryQuery {
  return listSchema.parse(Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, (Array.isArray(v) ? v[0] : v) || undefined])));
}

/** Live variants: active, of products that aren't archived. */
const LIVE = Prisma.sql`v."isActive" AND p."status" <> 'ARCHIVED'`;

/** Out of stock: nothing available. Low: 1..threshold available. */
export function stockFilterSql(filter: InventoryQuery['filter'], threshold: number): Prisma.Sql {
  if (filter === 'out') return Prisma.sql`AND ${LIVE} AND v."stock" - v."reservedStock" <= 0`;
  if (filter === 'low') return Prisma.sql`AND ${LIVE} AND v."stock" - v."reservedStock" > 0 AND v."stock" - v."reservedStock" <= ${threshold}`;
  return Prisma.empty;
}

export type InventoryRow = {
  id: string;
  sku: string;
  size: string;
  stock: number;
  reservedStock: number;
  available: number;
  costPrice: number | null;
  price: number;
  isActive: boolean;
  productId: string;
  productName: string;
  productStatus: string;
  colorName: string;
  colorHex: string;
};

export async function listInventory(query: InventoryQuery, threshold: number) {
  const where = Prisma.sql`
    WHERE TRUE
    ${query.q ? Prisma.sql`AND (v."sku" ILIKE ${`%${query.q}%`} OR p."name" ILIKE ${`%${query.q}%`})` : Prisma.empty}
    ${query.categoryId ? Prisma.sql`AND p."categoryId" = ${query.categoryId}` : Prisma.empty}
    ${stockFilterSql(query.filter, threshold)}`;
  const order = {
    product: Prisma.sql`p."name"`,
    sku: Prisma.sql`v."sku"`,
    stock: Prisma.sql`v."stock"`,
    available: Prisma.sql`(v."stock" - v."reservedStock")`,
  }[query.sort];
  const dir = query.dir === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;
  const from = Prisma.sql`FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId" JOIN "Color" c ON c."id" = v."colorId"`;
  const [rows, count] = await Promise.all([
    db.$queryRaw<InventoryRow[]>`
      SELECT v."id", v."sku", v."size", v."stock", v."reservedStock", (v."stock" - v."reservedStock") AS available, v."costPrice", v."price",
             v."isActive", p."id" AS "productId", p."name" AS "productName", p."status"::text AS "productStatus", c."name" AS "colorName", c."hex" AS "colorHex"
      ${from} ${where}
      ORDER BY ${order} ${dir}, p."name" ASC, c."name" ASC, v."size" ASC, v."id" ASC
      LIMIT ${INVENTORY_PAGE_SIZE} OFFSET ${(query.page - 1) * INVENTORY_PAGE_SIZE}`,
    db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n ${from} ${where}`,
  ]);
  return { rows: rows.map((r) => ({ ...r, available: Number(r.available) })), total: Number(count[0]?.n ?? 0) };
}

/** Low-stock and out-of-stock counts plus the lowest few (dashboard). */
export async function lowStock(threshold: number, take = 8) {
  const from = Prisma.sql`FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId" JOIN "Color" c ON c."id" = v."colorId"`;
  const [counts] = await db.$queryRaw<{ low: bigint; out: bigint }[]>`
    SELECT count(*) FILTER (WHERE v."stock" - v."reservedStock" > 0 AND v."stock" - v."reservedStock" <= ${threshold}) AS low,
           count(*) FILTER (WHERE v."stock" - v."reservedStock" <= 0) AS out
    ${from} WHERE ${LIVE}`;
  const rows = await db.$queryRaw<{ id: string; sku: string; size: string; available: number; productName: string; colorName: string }[]>`
    SELECT v."id", v."sku", v."size", (v."stock" - v."reservedStock")::int AS available, p."name" AS "productName", c."name" AS "colorName"
    ${from} WHERE ${LIVE} AND v."stock" - v."reservedStock" <= ${threshold}
    ORDER BY (v."stock" - v."reservedStock") ASC, p."name" ASC, v."sku" ASC LIMIT ${take}`;
  return { low: Number(counts?.low ?? 0), out: Number(counts?.out ?? 0), rows };
}

// ───────── Adjust ─────────

export const adjustSchema = z.strictObject({
  variantId: z.string().trim().min(1).max(40),
  direction: z.enum(['add', 'remove']),
  quantity: z.coerce.number({ error: 'Enter a whole number.' }).int({ error: 'Enter a whole number.' }).min(1, { error: 'At least 1.' }).max(100_000, { error: 'At most 100,000 at once.' }),
  reason: z.enum(ADJUST_REASONS, { error: 'Choose a reason.' }),
  note: z.string().trim().max(300, { error: 'Keep the note under 300 characters.' }).optional().transform((v) => v || null),
});

export type AdjustResult = { ok: true; message: string; stock: number } | { ok: false; status: number; message: string; field?: string };

type LockedVariant = { id: string; sku: string; stock: number; reservedStock: number; costPrice: number | null; productId: string };

export async function lockVariants(tx: Tx, ids: string[]): Promise<Map<string, LockedVariant>> {
  if (!ids.length) return new Map();
  const rows = await tx.$queryRaw<LockedVariant[]>`
    SELECT "id", "sku", "stock", "reservedStock", "costPrice", "productId" FROM "ProductVariant"
    WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
  return new Map(rows.map((r) => [r.id, r]));
}

/** Applies one stock change inside the caller's transaction (already locked). */
export async function applyStockChange(tx: Tx, v: LockedVariant, change: number, reason: AdjustReason, note: string | null, actor: Actor, refType = 'Manual') {
  await tx.$executeRaw`UPDATE "ProductVariant" SET "stock" = "stock" + ${change}, "updatedAt" = now() WHERE "id" = ${v.id}`;
  const movement = await tx.stockMovement.create({ data: { variantId: v.id, change, reason, note, refType, createdById: actor.id } });
  await logAudit({
    actor,
    action: 'inventory.adjust',
    entity: 'ProductVariant',
    entityId: v.id,
    before: { sku: v.sku, stock: v.stock, reservedStock: v.reservedStock },
    after: { stock: v.stock + change, change, reason, note, movementId: movement.id, source: refType },
    tx,
  });
}

/** Why a change can't be applied, or null. Removing never touches units held by unpaid orders. */
export function changeProblem(v: { stock: number; reservedStock: number }, change: number): string | null {
  if (change < 0 && -change > v.stock - v.reservedStock) {
    const free = Math.max(0, v.stock - v.reservedStock);
    return v.reservedStock > 0 ? `Only ${free} can be removed (${v.reservedStock} held for unpaid orders).` : `Only ${free} in stock.`;
  }
  if (v.stock + change > 1_000_000) return 'That would be more than 1,000,000 in stock.';
  return null;
}

export async function adjustStock(actor: Actor, raw: unknown): Promise<AdjustResult> {
  const parsed = adjustSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, status: 400, message: issue?.message ?? 'Invalid request.', field: issue?.path[0]?.toString() };
  }
  const { variantId, direction, quantity, reason, note } = parsed.data;
  const change = direction === 'add' ? quantity : -quantity;
  if (!reasonAllows(reason, change)) {
    return { ok: false, status: 400, field: 'reason', message: reason === 'RESTOCK' ? 'Restock only adds units.' : 'Damaged only removes units.' };
  }
  return db.$transaction(async (tx): Promise<AdjustResult> => {
    const v = (await lockVariants(tx, [variantId])).get(variantId);
    if (!v) return { ok: false, status: 404, message: 'Variant not found.' };
    const problem = changeProblem(v, change);
    if (problem) return { ok: false, status: 409, field: 'quantity', message: problem };
    await applyStockChange(tx, v, change, reason, note, actor);
    return { ok: true, message: `${v.sku}: ${change > 0 ? '+' : ''}${change}, now ${v.stock + change} in stock.`, stock: v.stock + change };
  });
}

// ───────── Cost price ─────────

export const costSchema = z.strictObject({ variantId: z.string().trim().min(1).max(40), cost: z.string().trim().max(15) });

export async function setCostPrice(actor: Actor, raw: unknown): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const parsed = costSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: 'Invalid request.' };
  const cost = parsed.data.cost === '' ? null : rupeesToPaise(parsed.data.cost);
  if (parsed.data.cost !== '' && cost === null) return { ok: false, message: 'Enter the cost in rupees, e.g. 650 or 650.50.' };
  return db.$transaction(async (tx) => {
    const v = (await lockVariants(tx, [parsed.data.variantId])).get(parsed.data.variantId);
    if (!v) return { ok: false as const, message: 'Variant not found.' };
    if (v.costPrice === cost) return { ok: true as const, message: 'Nothing changed.' };
    await tx.productVariant.update({ where: { id: v.id }, data: { costPrice: cost } });
    await logAudit({ actor, action: 'inventory.cost', entity: 'ProductVariant', entityId: v.id, before: { sku: v.sku, costPrice: v.costPrice }, after: { costPrice: cost }, tx });
    return { ok: true as const, message: 'Cost price saved.' };
  });
}

// ───────── History ─────────

export async function variantHistory(variantId: string, take = 100) {
  const variant = await db.productVariant.findUnique({
    where: { id: variantId },
    select: { id: true, sku: true, size: true, stock: true, reservedStock: true, costPrice: true, color: { select: { name: true } }, product: { select: { id: true, name: true, slug: true } } },
  });
  if (!variant) return null;
  const movements = await db.stockMovement.findMany({
    where: { variantId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take,
    include: { createdBy: { select: { name: true, email: true } } },
  });
  // Order numbers for movements that came from orders.
  const orderIds = [...new Set(movements.filter((m) => m.refType === 'Order' && m.refId).map((m) => m.refId!))];
  const orders = orderIds.length ? await db.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, orderNumber: true } }) : [];
  const numbers = new Map(orders.map((o) => [o.id, o.orderNumber]));
  return { variant, movements: movements.map((m) => ({ ...m, orderNumber: m.refId ? (numbers.get(m.refId) ?? null) : null })) };
}
