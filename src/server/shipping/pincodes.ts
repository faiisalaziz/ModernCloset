// Serviceable pincodes: where we deliver, with optional per-pincode shipping charges.
import { z } from 'zod';
import { db } from '@/lib/db';
import { Prisma } from '@/generated/prisma/client';
import { issuesToErrors } from '@/lib/catalog/validation';
import { findState, PINCODE_PATTERN } from '@/lib/india';
import { rupeesToPaise } from '@/lib/money';
import { parsePincodeCsv, type PincodeRow, type RowError } from '@/lib/shipping/pincode-csv';
import { logAudit } from '@/server/audit';

type Actor = { id: string };

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

export const pincodeListQuerySchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(60).optional()),
  status: z.preprocess(blank, z.enum(['active', 'inactive']).optional()).catch(undefined),
  sort: z.enum(['pincode', 'city', 'state', 'updatedAt']).catch('pincode'),
  dir: z.enum(['asc', 'desc']).catch('asc'),
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(10).max(200).catch(50),
});

export function parsePincodeQuery(params: Record<string, string | string[] | undefined>) {
  const flat = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const parsed = pincodeListQuerySchema.safeParse(flat);
  return parsed.success ? parsed.data : pincodeListQuerySchema.parse({});
}

export async function listPincodes(query: z.infer<typeof pincodeListQuerySchema>) {
  const where: Prisma.ServiceablePincodeWhereInput = {
    ...(query.status && { isActive: query.status === 'active' }),
    ...(query.q && {
      OR: [
        { pincode: { startsWith: query.q.replace(/\s/g, '') } },
        { city: { contains: query.q, mode: 'insensitive' } },
        { state: { contains: query.q, mode: 'insensitive' } },
      ],
    }),
  };
  const [rows, total, activeCount] = await Promise.all([
    db.serviceablePincode.findMany({ where, orderBy: [{ [query.sort]: query.dir }, { pincode: 'asc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    db.serviceablePincode.count({ where }),
    db.serviceablePincode.count({ where: { isActive: true } }),
  ]);
  return { rows, total, activeCount };
}

const chargeField = z.preprocess(
  blank,
  z
    .string()
    .optional()
    .transform((s, ctx) => {
      if (s === undefined) return null;
      const p = rupeesToPaise(s);
      if (p === null || p > 1_000_000) {
        ctx.addIssue({ code: 'custom', message: 'Enter rupees (up to ₹10,000), or leave empty to use the flat fee.' });
        return z.NEVER;
      }
      return p;
    }),
);

export const pincodeInputSchema = z.object({
  pincode: z.string().trim().regex(PINCODE_PATTERN, { error: 'Enter a 6-digit pincode (doesn’t start with 0).' }),
  city: z.string().trim().min(1, { error: 'Enter the city.' }).max(100, { error: 'Use 100 characters or fewer.' }),
  state: z
    .string()
    .trim()
    .refine((s) => !!findState(s), { error: 'Choose a state.' })
    .transform((s) => findState(s)!.name),
  shippingCharge: chargeField,
  isActive: z.boolean().default(true),
});

export type PincodeResult = { ok: true } | { ok: false; message?: string; errors?: Record<string, string> };

export async function createPincode(raw: Record<string, unknown>, actor: Actor): Promise<PincodeResult> {
  const parsed = pincodeInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: issuesToErrors(parsed.error) };
  try {
    await db.$transaction(async (tx) => {
      const p = await tx.serviceablePincode.create({ data: parsed.data });
      await logAudit({ tx, actor, action: 'pincode.create', entity: 'ServiceablePincode', entityId: p.pincode, after: p });
    });
    return { ok: true };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { ok: false, errors: { pincode: 'This pincode is already in the list. Search for it to edit it.' } };
    throw e;
  }
}

const updateSchema = z.object({ isActive: z.boolean().optional(), shippingCharge: chargeField.optional() });

/** Toggle active and/or change the shipping charge override. */
export async function updatePincode(id: string, raw: Record<string, unknown>, actor: Actor): Promise<PincodeResult> {
  const parsed = updateSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: issuesToErrors(parsed.error) };
  const before = await db.serviceablePincode.findUnique({ where: { id } });
  if (!before) return { ok: false, message: 'This pincode no longer exists.' };
  const data = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));
  await db.$transaction(async (tx) => {
    const after = await tx.serviceablePincode.update({ where: { id }, data });
    await logAudit({ tx, actor, action: 'pincode.update', entity: 'ServiceablePincode', entityId: before.pincode, before, after });
  });
  return { ok: true };
}

// ───────── CSV import ─────────

export type ImportPreview = {
  rows: (PincodeRow & { action: 'create' | 'update' })[];
  errors: RowError[];
  creates: number;
  updates: number;
};

/** Checks a CSV without saving anything. */
export async function previewPincodeImport(text: string): Promise<ImportPreview> {
  const { rows, errors } = parsePincodeCsv(text);
  const existing = new Set(
    (await db.serviceablePincode.findMany({ where: { pincode: { in: rows.map((r) => r.pincode) } }, select: { pincode: true } })).map((p) => p.pincode),
  );
  const withAction = rows.map((r) => ({ ...r, action: existing.has(r.pincode) ? ('update' as const) : ('create' as const) }));
  return { rows: withAction, errors, creates: withAction.filter((r) => r.action === 'create').length, updates: withAction.filter((r) => r.action === 'update').length };
}

/**
 * Re-checks the same CSV text on the server and saves the valid rows in one transaction.
 * Rows with errors are skipped (the admin saw them in the preview and chose to continue).
 */
export async function importPincodes(text: string, actor: Actor): Promise<{ ok: true; created: number; updated: number; skipped: number } | { ok: false; message: string }> {
  const preview = await previewPincodeImport(text);
  if (!preview.rows.length) return { ok: false, message: preview.errors[0]?.message ?? 'Nothing to import.' };

  await db.$transaction(
    async (tx) => {
      const fields = (r: PincodeRow) => ({ city: r.city, state: r.state, shippingCharge: r.shippingCharge, isActive: r.isActive });
      // New pincodes in one statement; existing ones updated individually.
      await tx.serviceablePincode.createMany({
        data: preview.rows.filter((r) => r.action === 'create').map((r) => ({ pincode: r.pincode, ...fields(r) })),
        skipDuplicates: true,
      });
      for (const r of preview.rows.filter((x) => x.action === 'update')) {
        await tx.serviceablePincode.update({ where: { pincode: r.pincode }, data: fields(r) });
      }
      await logAudit({
        tx,
        actor,
        action: 'pincode.import',
        entity: 'ServiceablePincode',
        entityId: 'csv',
        after: { created: preview.creates, updated: preview.updates, skipped: preview.errors.length, pincodes: preview.rows.slice(0, 200).map((r) => r.pincode) },
      });
    },
    { timeout: 60_000 },
  );
  return { ok: true, created: preview.creates, updated: preview.updates, skipped: preview.errors.length };
}
