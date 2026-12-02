import type { Prisma } from '@/generated/prisma/client';

const yearFmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', year: 'numeric' });

/**
 * Next order number, WEB-2026-000001, from the Counter table ("order:2026").
 * The row is incremented with one UPDATE … RETURNING inside the order's transaction, so it stays
 * locked until that transaction ends: two checkouts can never get the same number, and a rolled-back
 * checkout gives its number back (no gaps). Order.orderNumber is also unique as a backstop.
 */
export async function nextOrderNumber(tx: Prisma.TransactionClient, now = new Date()): Promise<string> {
  const year = yearFmt.format(now);
  const key = `order:${year}`;
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "Counter" ("key", "value", "createdAt", "updatedAt") VALUES (${key}, 1, now(), now())
    ON CONFLICT ("key") DO UPDATE SET "value" = "Counter"."value" + 1, "updatedAt" = now()
    RETURNING "value"`;
  return formatOrderNumber(year, rows[0]!.value);
}

export function formatOrderNumber(year: string, n: number): string {
  return `WEB-${year}-${String(n).padStart(6, '0')}`;
}

export const ORDER_NUMBER_PATTERN = /^WEB-\d{4}-\d{6,}$/;
