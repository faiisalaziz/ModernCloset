import type { Prisma } from '@/generated/prisma/client';

// Sequential GST invoice numbers per Indian financial year (1 April – 31 March, India time),
// from the Counter table ("invoice:2026-27"), bumped inside the payment transaction: no gaps, no repeats.

const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' });

/** "2026-27" for any date from 1 Apr 2026 to 31 Mar 2027 (India time). */
export function financialYear(now: Date): string {
  const p = Object.fromEntries(parts.formatToParts(now).map((x) => [x.type, x.value]));
  const y = Number(p.year);
  const start = Number(p.month) >= 4 ? y : y - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}

/** GST invoice numbers may be at most 16 characters (letters, digits, "/" and "-"). */
export const MAX_INVOICE_LENGTH = 16;

/** MC/26-27/000001; without slashes (MC2627000001) if the prefix makes it too long. */
export function formatInvoiceNumber(prefix: string, fy: string, n: number): string {
  const short = `${fy.slice(2, 4)}-${fy.slice(5, 7)}`;
  const seq = String(n).padStart(6, '0');
  const withSlashes = `${prefix}/${short}/${seq}`;
  if (withSlashes.length <= MAX_INVOICE_LENGTH) return withSlashes;
  const compact = `${prefix}${short.replace('-', '')}${seq}`;
  if (compact.length <= MAX_INVOICE_LENGTH) return compact;
  throw new Error(`Invoice prefix "${prefix}" is too long for a 16-character GST invoice number.`);
}

export async function nextInvoiceNumber(tx: Prisma.TransactionClient, prefix: string, now = new Date()) {
  const fy = financialYear(now);
  const key = `invoice:${fy}`;
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "Counter" ("key", "value", "createdAt", "updatedAt") VALUES (${key}, 1, now(), now())
    ON CONFLICT ("key") DO UPDATE SET "value" = "Counter"."value" + 1, "updatedAt" = now()
    RETURNING "value"`;
  return { invoiceNumber: formatInvoiceNumber(prefix, fy, rows[0]!.value), financialYear: fy };
}
