// The global colour palette products pick from.
import { z } from 'zod';
import { db } from '@/lib/db';
import { Prisma } from '@/generated/prisma/client';
import { issuesToErrors } from '@/lib/catalog/validation';
import { logAudit } from '@/server/audit';
import { revalidateCatalog } from './revalidate';

type Actor = { id: string };

export const colorInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: 'Enter a colour name.' })
    .max(40, { error: 'Use 40 characters or fewer.' })
    .transform((s) => s.replace(/\s+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())),
  hex: z
    .string()
    .trim()
    .regex(/^#?[0-9a-fA-F]{6}$/, { error: 'Pick a colour, or type a hex code like #1F2A44.' })
    .transform((h) => `#${h.replace('#', '').toLowerCase()}`),
});

export type ColorResult = { ok: true; color: { id: string; name: string; hex: string } } | { ok: false; message?: string; errors?: Record<string, string> };

/** "navy" and "Navy" are the same colour. */
async function nameTaken(name: string, exceptId?: string) {
  return Boolean(await db.color.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, ...(exceptId && { id: { not: exceptId } }) }, select: { id: true } }));
}

export async function listColors() {
  return db.color.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { variants: true, images: true } } } });
}

export async function createColor(raw: Record<string, unknown>, actor: Actor): Promise<ColorResult> {
  const parsed = colorInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: issuesToErrors(parsed.error) };
  if (await nameTaken(parsed.data.name)) return { ok: false, errors: { name: 'That colour already exists.' } };
  try {
    const color = await db.$transaction(async (tx) => {
      const c = await tx.color.create({ data: parsed.data });
      await logAudit({ tx, actor, action: 'color.create', entity: 'Color', entityId: c.id, after: c });
      return c;
    });
    return { ok: true, color: { id: color.id, name: color.name, hex: color.hex } };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { ok: false, errors: { name: 'That colour already exists.' } };
    throw e;
  }
}

export async function updateColor(id: string, raw: Record<string, unknown>, actor: Actor): Promise<ColorResult> {
  const parsed = colorInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: issuesToErrors(parsed.error) };
  const before = await db.color.findUnique({ where: { id } });
  if (!before) return { ok: false, message: 'This colour no longer exists.' };
  if (await nameTaken(parsed.data.name, id)) return { ok: false, errors: { name: 'That colour already exists.' } };
  const after = await db.$transaction(async (tx) => {
    const c = await tx.color.update({ where: { id }, data: parsed.data });
    await logAudit({ tx, actor, action: 'color.update', entity: 'Color', entityId: id, before, after: c });
    return c;
  });
  revalidateCatalog();
  return { ok: true, color: { id: after.id, name: after.name, hex: after.hex } };
}

/** Blocked while any variant uses the colour. Images tagged with it fall back to "all colours". */
export async function deleteColor(id: string, actor: Actor): Promise<{ ok: true } | { ok: false; message: string }> {
  const color = await db.color.findUnique({ where: { id }, include: { _count: { select: { variants: true } } } });
  if (!color) return { ok: false, message: 'This colour no longer exists.' };
  if (color._count.variants) {
    return { ok: false, message: `“${color.name}” is used by ${color._count.variants} variant${color._count.variants === 1 ? '' : 's'}, so it can’t be deleted.` };
  }
  await db.$transaction(async (tx) => {
    await tx.color.delete({ where: { id } });
    await logAudit({ tx, actor, action: 'color.delete', entity: 'Color', entityId: id, before: color });
  });
  revalidateCatalog();
  return { ok: true };
}
