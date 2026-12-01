import { createHash, randomBytes } from 'node:crypto';
import { db } from '@/lib/db';
import type { AuthTokenType } from '@/generated/prisma/client';

export const TOKEN_TTL_MS: Record<AuthTokenType, number> = {
  EMAIL_VERIFY: 24 * 60 * 60 * 1000, // 24 hours
  PASSWORD_RESET: 60 * 60 * 1000, // 1 hour
};

export function hashToken(raw: string) {
  return createHash('sha256').update(raw).digest('hex');
}

/**
 * Issues a new single-use token and cancels any unused ones of the same type,
 * so only the most recent link works. Returns the raw token for the email link;
 * only its hash is stored.
 */
export async function issueToken(userId: string, type: AuthTokenType) {
  const raw = randomBytes(32).toString('base64url');
  const now = new Date();
  await db.$transaction([
    db.authToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: now } }),
    db.authToken.create({
      data: { userId, type, tokenHash: hashToken(raw), expiresAt: new Date(now.getTime() + TOKEN_TTL_MS[type]) },
    }),
  ]);
  return raw;
}

/**
 * Marks a token as used and returns its user ID, or null if the token is unknown,
 * expired or already used. A single conditional UPDATE does the check and the
 * "use", so two simultaneous clicks can't both succeed.
 */
export async function consumeToken(raw: string, type: AuthTokenType): Promise<string | null> {
  if (!raw || raw.length > 200) return null;
  const tokenHash = hashToken(raw);
  const now = new Date();
  const { count } = await db.authToken.updateMany({
    where: { tokenHash, type, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (count !== 1) return null;
  const token = await db.authToken.findUnique({ where: { tokenHash }, select: { userId: true } });
  return token?.userId ?? null;
}
