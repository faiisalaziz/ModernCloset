// WHAT COUNTS AS A SALE. One definition, used by the dashboard, the charts and every report.
//
//   Sale        = an order whose payment was confirmed (Order.paidAt is set), for its grand total
//                 (incl. GST and shipping), dated by paidAt in India time. Orders cancelled or returned
//                 after payment stay sales on their paid day; their money comes back as refunds.
//   Refund      = a Refund that Razorpay confirmed (status PROCESSED), dated by Refund.processedAt (IST).
//                 Pending and failed refunds are not subtracted.
//   Net sales   = sales − refunds.
//   AOV         = net sales ÷ number of sale orders.
//
// Product/category reports use the lines (after their coupon share: lineTotal − discountAmount) of sale
// orders that were NOT cancelled or refunded in full;
// the remaining money is shown in reconciliation rows so the report still adds up to net sales.
//
// Times: paidAt / processedAt are written by the app (UTC). Ranges are compared as UTC timestamps and
// days are grouped by converting to Asia/Kolkata in SQL, independent of the database's own timezone.

import { Prisma } from '@/generated/prisma/client';

/** A JS Date as a UTC `timestamp` literal (the columns are timestamp-without-time-zone holding UTC). */
export function utc(d: Date): Prisma.Sql {
  return Prisma.sql`${d.toISOString().slice(0, 23).replace('T', ' ')}::timestamp`;
}

/** SQL for the India calendar day of a UTC timestamp column, e.g. istDay('o."paidAt"'). */
export function istDay(column: string): Prisma.Sql {
  if (!/^[a-z]+\."[A-Za-z]+"$/.test(column)) throw new Error('istDay: unexpected column');
  return Prisma.raw(`to_char((${column} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`);
}

/** Orders that count as sales, paid within [start, end). Table alias must be `o`. */
export function saleInRange(start: Date, end: Date): Prisma.Sql {
  return Prisma.sql`o."paidAt" IS NOT NULL AND o."paidAt" >= ${utc(start)} AND o."paidAt" < ${utc(end)}`;
}

/** Refunds that count, processed within [start, end). Table alias must be `r`. */
export function refundInRange(start: Date, end: Date): Prisma.Sql {
  return Prisma.sql`r."status" = 'PROCESSED' AND r."processedAt" >= ${utc(start)} AND r."processedAt" < ${utc(end)}`;
}

/** Sale orders left out of product/category lines (their money was given back, or will be, in full). */
export const FULLY_REVERSED_STATUSES = ['CANCELLED', 'REFUNDED'] as const;

export const num = (v: bigint | number | string | null | undefined): number => (v === null || v === undefined ? 0 : Number(v));
