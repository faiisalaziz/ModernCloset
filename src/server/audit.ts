// Audit trail for admin and system actions.
//   await logAudit({ actor: user, action: 'product.update', entity: 'Product', entityId: id, before, after });
// Pass `tx` to write the entry inside the same transaction as the change, so a change
// and its audit entry are saved together or not at all.
import { z } from 'zod';
import { db } from '@/lib/db';
import type { Prisma } from '@/generated/prisma/client';

type Client = Prisma.TransactionClient | typeof db;

export type AuditInput = {
  /** The user who did it; null for the system (webhooks, scripts, scheduled jobs). */
  actor: { id: string } | string | null;
  /** Dotted verb, e.g. "product.update", "order.status.change", "user.role.grant". */
  action: string;
  /** Model name, e.g. "Product". */
  entity: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  /** Defaults to the current request's IP when called during a request. */
  ip?: string | null;
  tx?: Client;
};

const SECRET_KEY = /password|secret|token|hash|otp|cvv|card/i;

/** Copy safe for storing: Dates → ISO strings, secret-looking fields → "[redacted]". */
export function redact(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined) return undefined;
  const json = JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v).map(([k, child]) => [k, SECRET_KEY.test(k) && child != null ? '[redacted]' : walk(child)]),
      );
    }
    return v;
  };
  return walk(json) as Prisma.InputJsonValue;
}

async function requestIp(): Promise<string | null> {
  try {
    const { headers } = await import('next/headers');
    const { clientIp } = await import('@/server/auth/rate-limit');
    return clientIp(await headers());
  } catch {
    return null; // not inside a request (script, test)
  }
}

export async function logAudit(input: AuditInput) {
  const client = input.tx ?? db;
  const actorId = typeof input.actor === 'string' ? input.actor : (input.actor?.id ?? null);
  return client.auditLog.create({
    data: {
      actorId,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId,
      before: redact(input.before),
      after: redact(input.after),
      ip: input.ip === undefined ? await requestIp() : input.ip,
    },
  });
}

// ───────────────────────── Reading the log ─────────────────────────

const AUDIT_SORTS = ['createdAt', 'action', 'entity'] as const;

const blankToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optionalText = z.preprocess(blankToUndefined, z.string().trim().max(200).optional());
const optionalDate = z.preprocess(blankToUndefined, z.coerce.date().optional());

export const auditQuerySchema = z.object({
  q: optionalText, // searches action, entity and record ID
  action: optionalText,
  entity: optionalText,
  entityId: optionalText,
  actor: optionalText, // actor email (contains)
  from: optionalDate,
  to: optionalDate,
  sort: z.enum(AUDIT_SORTS).catch('createdAt'),
  dir: z.enum(['asc', 'desc']).catch('desc'),
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(5).max(100).catch(25),
});

export type AuditQuery = z.infer<typeof auditQuerySchema>;

/** Parses URL search params (untrusted) into a safe query; bad values fall back to defaults. */
export function parseAuditQuery(params: Record<string, string | string[] | undefined> | URLSearchParams): AuditQuery {
  const obj =
    params instanceof URLSearchParams
      ? Object.fromEntries(params)
      : Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const parsed = auditQuerySchema.safeParse(obj);
  return parsed.success ? parsed.data : auditQuerySchema.parse({});
}

export async function queryAuditLog(query: AuditQuery) {
  const contains = (s: string) => ({ contains: s, mode: 'insensitive' as const });
  const to = query.to ? new Date(query.to.getTime() + 24 * 60 * 60 * 1000 - 1) : undefined; // include the whole "to" day

  const where: Prisma.AuditLogWhereInput = {
    ...(query.action && { action: contains(query.action) }),
    ...(query.entity && { entity: contains(query.entity) }),
    ...(query.entityId && { entityId: query.entityId }),
    ...(query.actor && { actor: { email: contains(query.actor) } }),
    ...((query.from || to) && { createdAt: { ...(query.from && { gte: query.from }), ...(to && { lte: to }) } }),
    ...(query.q && {
      OR: [{ action: contains(query.q) }, { entity: contains(query.q) }, { entityId: contains(query.q) }],
    }),
  };

  const [rows, total] = await Promise.all([
    db.auditLog.findMany({
      where,
      orderBy: [{ [query.sort]: query.dir }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: { actor: { select: { id: true, email: true, name: true } } },
    }),
    db.auditLog.count({ where }),
  ]);
  return { rows, total };
}
