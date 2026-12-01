import { randomUUID } from 'node:crypto';
import { db } from '../../src/lib/db';
import { setEmailService, type EmailMessage } from '../../src/server/email';
import { hashPassword } from '../../src/server/auth/passwords';
import type { Role } from '../../src/generated/prisma/client';

export const RUN = randomUUID().slice(0, 8);

/** Unique test email; every test user lives under this run's domain for cleanup. */
export function testEmail(label = 'user') {
  return `${label}-${randomUUID().slice(0, 6)}@test-${RUN}.example.com`;
}

/** Fresh IP per test so rate limits from one test don't affect another. */
export function testIp() {
  return `test-${RUN}-${randomUUID().slice(0, 6)}`;
}

export const sentEmails: EmailMessage[] = [];
setEmailService({
  async send(message) {
    sentEmails.push(message);
  },
});

export function lastEmailTo(to: string) {
  return [...sentEmails].reverse().find((m) => m.to === to);
}

/** Pulls the ?token=... value out of the link in an email. */
export function tokenFrom(message: EmailMessage | undefined) {
  const match = message?.text.match(/token=([A-Za-z0-9_-]+)/);
  if (!match) throw new Error('No token link in email');
  return match[1]!;
}

export const STRONG_PASSWORD = 'Indigo-Quilted-Parka-42';

export async function createUser(opts: { role?: Role; isBlocked?: boolean; verified?: boolean; password?: string } = {}) {
  return db.user.create({
    data: {
      email: testEmail(opts.role?.toLowerCase() ?? 'user'),
      name: 'Test User',
      passwordHash: await hashPassword(opts.password ?? STRONG_PASSWORD),
      role: opts.role ?? 'CUSTOMER',
      isBlocked: opts.isBlocked ?? false,
      emailVerified: opts.verified ? new Date() : null,
    },
  });
}

export async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: `@test-${RUN}.example.com` } } }); // cascades tokens
  await db.rateLimit.deleteMany({ where: { OR: [{ key: { contains: `test-${RUN}` } }, { key: { contains: `@test-${RUN}.example.com` } }] } });
  await db.$disconnect();
}
