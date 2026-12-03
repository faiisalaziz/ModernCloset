// Reports for the admin (and the dashboard). Every money figure follows ./definition.ts.
// All amounts are integer paise; all days are India days.

import { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { daysBetween, type DayRange } from '@/lib/ist';
import { getSettings, gstConfig } from '@/server/settings';
import { gstForLine, gstRateFor } from '@/server/tax/gst';
import { FULLY_REVERSED_STATUSES, istDay, num, refundInRange, saleInRange } from './definition';

type Client = Prisma.TransactionClient | typeof db;

// ───────── Sales ─────────

export type SalesTotals = { orders: number; gross: number; refunds: number; net: number; aov: number };

export async function salesTotals(range: Pick<DayRange, 'start' | 'end'>, client: Client = db): Promise<SalesTotals> {
  const [s] = await client.$queryRaw<{ orders: bigint; gross: bigint | null }[]>`
    SELECT count(*) AS orders, sum(o."grandTotal") AS gross FROM "Order" o WHERE ${saleInRange(range.start, range.end)}`;
  const [r] = await client.$queryRaw<{ refunds: bigint | null }[]>`
    SELECT sum(r."amount") AS refunds FROM "Refund" r WHERE ${refundInRange(range.start, range.end)}`;
  const orders = num(s?.orders);
  const gross = num(s?.gross);
  const refunds = num(r?.refunds);
  const net = gross - refunds;
  return { orders, gross, refunds, net, aov: orders ? Math.round(net / orders) : 0 };
}

export type DayRow = { day: string; orders: number; gross: number; refunds: number; net: number };

/** One row per India day in the range (days without sales included, as zero). */
export async function salesByDay(range: DayRange, client: Client = db): Promise<DayRow[]> {
  const sales = await client.$queryRaw<{ day: string; orders: bigint; gross: bigint }[]>`
    SELECT ${istDay('o."paidAt"')} AS day, count(*) AS orders, sum(o."grandTotal") AS gross
    FROM "Order" o WHERE ${saleInRange(range.start, range.end)} GROUP BY 1`;
  const refunds = await client.$queryRaw<{ day: string; refunds: bigint }[]>`
    SELECT ${istDay('r."processedAt"')} AS day, sum(r."amount") AS refunds
    FROM "Refund" r WHERE ${refundInRange(range.start, range.end)} GROUP BY 1`;
  const s = new Map(sales.map((x) => [x.day, x]));
  const r = new Map(refunds.map((x) => [x.day, num(x.refunds)]));
  return daysBetween(range.from, range.to).map((day) => {
    const gross = num(s.get(day)?.gross);
    const ref = r.get(day) ?? 0;
    return { day, orders: num(s.get(day)?.orders), gross, refunds: ref, net: gross - ref };
  });
}

// ───────── By product / category (with reconciliation) ─────────

export type LineGroup = { key: string; name: string; sku?: string; units: number; sales: number; taxable: number; gst: number };
export type Reconciliation = {
  lines: number; // product lines of kept orders
  charges: number; // shipping (and GST added on top, for exclusive prices) on kept orders
  reversed: number; // sale orders later cancelled/refunded in full (not split by product)
  refunds: number; // refunds processed in the range (subtracted)
  net: number; // = lines + charges + reversed − refunds = net sales
};

async function reconciliation(range: DayRange, client: Client): Promise<Reconciliation> {
  const reversed = Prisma.join(FULLY_REVERSED_STATUSES.map((s) => Prisma.sql`${s}::"OrderStatus"`));
  const [k] = await client.$queryRaw<{ kept: bigint | null; reversed: bigint | null }[]>`
    SELECT sum(CASE WHEN o."status" IN (${reversed}) THEN 0 ELSE o."grandTotal" END) AS kept,
           sum(CASE WHEN o."status" IN (${reversed}) THEN o."grandTotal" ELSE 0 END) AS reversed
    FROM "Order" o WHERE ${saleInRange(range.start, range.end)}`;
  const [l] = await client.$queryRaw<{ lines: bigint | null }[]>`
    SELECT sum(i."lineTotal" - i."discountAmount") AS lines FROM "OrderItem" i JOIN "Order" o ON o."id" = i."orderId"
    WHERE ${saleInRange(range.start, range.end)} AND o."status" NOT IN (${reversed})`;
  const totals = await salesTotals(range, client);
  const lines = num(l?.lines);
  return { lines, charges: num(k?.kept) - lines, reversed: num(k?.reversed), refunds: totals.refunds, net: totals.net };
}

export async function salesByProduct(range: DayRange, client: Client = db): Promise<{ rows: LineGroup[]; recon: Reconciliation }> {
  const reversed = Prisma.join(FULLY_REVERSED_STATUSES.map((s) => Prisma.sql`${s}::"OrderStatus"`));
  const rows = await client.$queryRaw<{ key: string; name: string; units: bigint; sales: bigint; taxable: bigint; gst: bigint }[]>`
    SELECT p."id" AS key, p."name" AS name, sum(i."quantity") AS units, sum(i."lineTotal" - i."discountAmount") AS sales,
           sum(i."taxableValue") AS taxable, sum(i."gstAmount") AS gst
    FROM "OrderItem" i
    JOIN "Order" o ON o."id" = i."orderId"
    JOIN "ProductVariant" v ON v."id" = i."variantId"
    JOIN "Product" p ON p."id" = v."productId"
    WHERE ${saleInRange(range.start, range.end)} AND o."status" NOT IN (${reversed})
    GROUP BY p."id", p."name" ORDER BY sales DESC, name ASC`;
  return { rows: rows.map((r) => ({ key: r.key, name: r.name, units: num(r.units), sales: num(r.sales), taxable: num(r.taxable), gst: num(r.gst) })), recon: await reconciliation(range, client) };
}

export async function salesByCategory(range: DayRange, client: Client = db): Promise<{ rows: LineGroup[]; recon: Reconciliation }> {
  const reversed = Prisma.join(FULLY_REVERSED_STATUSES.map((s) => Prisma.sql`${s}::"OrderStatus"`));
  const rows = await client.$queryRaw<{ key: string; name: string; units: bigint; sales: bigint; taxable: bigint; gst: bigint }[]>`
    SELECT c."id" AS key, c."name" AS name, sum(i."quantity") AS units, sum(i."lineTotal" - i."discountAmount") AS sales,
           sum(i."taxableValue") AS taxable, sum(i."gstAmount") AS gst
    FROM "OrderItem" i
    JOIN "Order" o ON o."id" = i."orderId"
    JOIN "ProductVariant" v ON v."id" = i."variantId"
    JOIN "Product" p ON p."id" = v."productId"
    JOIN "Category" c ON c."id" = p."categoryId"
    WHERE ${saleInRange(range.start, range.end)} AND o."status" NOT IN (${reversed})
    GROUP BY c."id", c."name" ORDER BY sales DESC, name ASC`;
  return { rows: rows.map((r) => ({ key: r.key, name: r.name, units: num(r.units), sales: num(r.sales), taxable: num(r.taxable), gst: num(r.gst) })), recon: await reconciliation(range, client) };
}

// ───────── GST summary (for the CA) ─────────

export type GstRow = { rate: number; label: string; taxable: number; cgst: number; sgst: number; igst: number; gst: number };
export type GstSummary = {
  rows: GstRow[]; // one per rate, plus "Shipping" when shipping carried GST
  totals: Omit<GstRow, 'rate' | 'label'> & { invoiceValue: number; orders: number };
  refunds: number; // processed in the range (credit notes / adjustments: ask the CA)
};

/**
 * Output GST on every sale order paid in the range (an invoice was issued for each), grouped by rate.
 * Shipping GST (when the setting was on) = order totals − item totals. Totals equal the orders' own totals.
 */
export async function gstSummary(range: DayRange, client: Client = db): Promise<GstSummary> {
  const items = await client.$queryRaw<{ rate: number; taxable: bigint; cgst: bigint; sgst: bigint; igst: bigint; gst: bigint }[]>`
    SELECT i."gstRate" AS rate, sum(i."taxableValue") AS taxable, sum(i."cgstAmount") AS cgst, sum(i."sgstAmount") AS sgst,
           sum(i."igstAmount") AS igst, sum(i."gstAmount") AS gst
    FROM "OrderItem" i JOIN "Order" o ON o."id" = i."orderId"
    WHERE ${saleInRange(range.start, range.end)} GROUP BY i."gstRate" ORDER BY i."gstRate"`;
  const [o] = await client.$queryRaw<{ orders: bigint; taxable: bigint | null; cgst: bigint | null; sgst: bigint | null; igst: bigint | null; tax: bigint | null; grand: bigint | null; shipping: bigint | null; inclusive: bigint | null }[]>`
    SELECT count(*) AS orders, sum(o."taxableTotal") AS taxable, sum(o."cgstTotal") AS cgst, sum(o."sgstTotal") AS sgst,
           sum(o."igstTotal") AS igst, sum(o."taxTotal") AS tax, sum(o."grandTotal") AS grand,
           sum(o."shippingTotal") AS shipping, sum(CASE WHEN o."pricesIncludeGst" THEN o."shippingTotal" ELSE 0 END) AS inclusive
    FROM "Order" o WHERE ${saleInRange(range.start, range.end)}`;
  const refunds = (await salesTotals(range, client)).refunds;

  const rows: GstRow[] = items.map((r) => ({ rate: r.rate, label: `${r.rate / 100}%`, taxable: num(r.taxable), cgst: num(r.cgst), sgst: num(r.sgst), igst: num(r.igst), gst: num(r.gst) }));
  const sum = (k: 'taxable' | 'cgst' | 'sgst' | 'igst' | 'gst') => rows.reduce((s, r) => s + r[k], 0);
  const shipCgst = num(o?.cgst) - sum('cgst');
  const shipSgst = num(o?.sgst) - sum('sgst');
  const shipIgst = num(o?.igst) - sum('igst');
  const shipGst = shipCgst + shipSgst + shipIgst;
  // Shipping's taxable value: the charge, minus its GST when prices include GST.
  const shippingTaxable = num(o?.shipping) - (num(o?.inclusive) > 0 ? Math.min(shipGst, num(o?.inclusive)) : 0);
  if (num(o?.shipping) > 0) rows.push({ rate: -1, label: shipGst ? 'Shipping (taxed)' : 'Shipping (no GST)', taxable: shippingTaxable, cgst: shipCgst, sgst: shipSgst, igst: shipIgst, gst: shipGst });

  return {
    rows,
    totals: {
      taxable: rows.reduce((s, r) => s + r.taxable, 0),
      cgst: num(o?.cgst),
      sgst: num(o?.sgst),
      igst: num(o?.igst),
      gst: num(o?.tax),
      invoiceValue: num(o?.grand),
      orders: num(o?.orders),
    },
    refunds,
  };
}

// ───────── Refunds ─────────

export async function refundsReport(range: DayRange, client: Client = db) {
  const processed = await client.refund.findMany({
    where: { status: 'PROCESSED', processedAt: { gte: range.start, lt: range.end } },
    orderBy: { processedAt: 'asc' },
    include: { order: { select: { orderNumber: true, grandTotal: true } }, createdBy: { select: { name: true, email: true } } },
  });
  // Not yet processed (any date): still waiting at Razorpay, or failed and needing attention.
  const open = await client.refund.findMany({
    where: { status: { in: ['PENDING', 'FAILED'] } },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: { order: { select: { orderNumber: true, grandTotal: true } }, createdBy: { select: { name: true, email: true } } },
  });
  return { processed, open, total: processed.reduce((s, r) => s + r.amount, 0) };
}

// ───────── Stock valuation (as of now) ─────────

export type StockValueRow = {
  variantId: string;
  sku: string;
  product: string;
  color: string;
  size: string;
  units: number;
  costPrice: number | null;
  costValue: number | null;
  priceExGst: number; // selling price per piece without GST
  priceValue: number;
};

export async function stockValuation(client: Client = db) {
  const settings = await getSettings();
  const config = gstConfig(settings);
  const variants = await client.productVariant.findMany({
    where: { stock: { gt: 0 } },
    orderBy: [{ product: { name: 'asc' } }, { sku: 'asc' }],
    select: { id: true, sku: true, size: true, stock: true, price: true, costPrice: true, color: { select: { name: true } }, product: { select: { name: true, gstRateOverride: true } } },
  });
  const rows: StockValueRow[] = variants.map((v) => {
    let rate: number;
    try {
      rate = gstRateFor(v.price, config, v.product.gstRateOverride);
    } catch {
      rate = v.product.gstRateOverride ?? settings['gst.defaultRateBps'];
    }
    const priceExGst = gstForLine(v.price, rate, config.pricesIncludeGst).taxableValue;
    return {
      variantId: v.id,
      sku: v.sku,
      product: v.product.name,
      color: v.color.name,
      size: v.size,
      units: v.stock,
      costPrice: v.costPrice,
      costValue: v.costPrice === null ? null : v.costPrice * v.stock,
      priceExGst,
      priceValue: priceExGst * v.stock,
    };
  });
  return {
    rows,
    totals: {
      units: rows.reduce((s, r) => s + r.units, 0),
      costValue: rows.reduce((s, r) => s + (r.costValue ?? 0), 0),
      priceValue: rows.reduce((s, r) => s + r.priceValue, 0),
      missingCost: rows.filter((r) => r.costPrice === null).length,
    },
  };
}
