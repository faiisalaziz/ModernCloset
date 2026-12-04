// Admin › Customers: the account list, and blocking/unblocking (customers.block, ADMIN only).
// Blocking takes effect on the very next request everywhere: every page and API re-reads isBlocked, and
// sessionVersion is bumped so existing sessions end. Blocked people can't log in or place orders, not even
// as a guest with the same email. Every change is audited with its reason.
import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { logAudit } from '@/server/audit';

export const CUSTOMERS_PAGE_SIZE = 25;

export type CustomerListQuery = { q: string; status: 'all' | 'blocked' | 'staff'; page: number };

export function parseCustomerQuery(raw: Record<string, string | string[] | undefined>): CustomerListQuery {
  const one = (k: string) => (Array.isArray(raw[k]) ? raw[k]![0] : (raw[k] as string | undefined)) ?? '';
  const status = one('status');
  return {
    q: one('q').trim().slice(0, 80),
    status: status === 'blocked' || status === 'staff' ? status : 'all',
    page: Math.max(1, Math.min(10_000, Number(one('page')) || 1)),
  };
}

export async function listCustomers(query: CustomerListQuery) {
  const where: Prisma.UserWhereInput = { deletedAt: null };
  if (query.status === 'blocked') where.isBlocked = true;
  if (query.status === 'staff') where.role = { in: ['STAFF', 'ADMIN'] };
  if (query.q) {
    const digits = query.q.replace(/\D/g, '');
    where.OR = [
      { email: { contains: query.q, mode: 'insensitive' } },
      { name: { contains: query.q, mode: 'insensitive' } },
      ...(digits.length >= 4 ? [{ phone: { contains: digits.slice(-10) } }] : []),
    ];
  }
  const [rows, total] = await Promise.all([
    db.user.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * CUSTOMERS_PAGE_SIZE,
      take: CUSTOMERS_PAGE_SIZE,
      select: { id: true, name: true, email: true, phone: true, role: true, isBlocked: true, emailVerified: true, createdAt: true, _count: { select: { orders: true } } },
    }),
    db.user.count({ where }),
  ]);
  return { rows, total };
}

const blockSchema = z.strictObject({
  userId: z.string().trim().min(1).max(40),
  blocked: z.boolean(),
  reason: z.string().trim().min(3, { error: 'Give a short reason (it goes in the audit log).' }).max(300, { error: 'Keep the reason under 300 characters.' }),
});

export type BlockResult = { ok: true; message: string } | { ok: false; message: string };

export async function setAccountBlocked(actor: { id: string }, raw: unknown): Promise<BlockResult> {
  const parsed = blockSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid request.' };
  const { userId, blocked, reason } = parsed.data;
  if (blocked && userId === actor.id) return { ok: false, message: 'You can’t block your own account.' };

  return db.$transaction(async (tx) => {
    // Locks, always in the same order so two admins blocking each other can't deadlock: for an admin
    // target, every admin row (by id, which includes the target); otherwise just the target.
    const peek = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (peek?.role === 'ADMIN') await tx.$queryRaw`SELECT "id" FROM "User" WHERE "role" = 'ADMIN' ORDER BY "id" FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, email: true, role: true, isBlocked: true, deletedAt: true } });
    if (!user || user.deletedAt) return { ok: false, message: 'That account no longer exists.' };
    if (user.isBlocked === blocked) return { ok: true, message: blocked ? 'Already blocked.' : 'Already active.' };

    if (blocked && user.role === 'ADMIN') {
      if (peek?.role !== 'ADMIN') await tx.$queryRaw`SELECT "id" FROM "User" WHERE "role" = 'ADMIN' ORDER BY "id" FOR UPDATE`;
      const otherAdmins = await tx.user.count({ where: { role: 'ADMIN', isBlocked: false, deletedAt: null, id: { not: user.id } } });
      if (otherAdmins === 0) return { ok: false, message: 'This is the last active admin; it can’t be blocked.' };
    }

    await tx.user.update({
      where: { id: user.id },
      // Blocking also ends every existing session (sessionVersion); unblocking doesn't need to.
      data: blocked ? { isBlocked: true, sessionVersion: { increment: 1 } } : { isBlocked: false },
    });
    await logAudit({
      tx,
      actor,
      action: blocked ? 'user.block' : 'user.unblock',
      entity: 'User',
      entityId: user.id,
      before: { isBlocked: user.isBlocked },
      after: { isBlocked: blocked, reason },
    });
    return { ok: true, message: blocked ? `${user.email} is blocked and has been logged out everywhere.` : `${user.email} can use the shop again.` };
  });
}
