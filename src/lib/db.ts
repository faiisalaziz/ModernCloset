import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

// One Prisma client per server process.
// In development, Next.js hot reload re-runs this module on every change; keeping the
// client on globalThis stops each reload from opening a new pool of connections.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set. Add it to .env');
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

export const db = globalForPrisma.prisma ?? createClient();

/** True while .env still holds the example database URL from .env.example (dev hint only). */
export function databaseUrlIsPlaceholder() {
  const url = process.env.DATABASE_URL ?? '';
  return !url || url.includes('USER:PASSWORD') || url.includes('ep-xxxx');
}

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db;
