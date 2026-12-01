// Fills in store settings that don't exist yet. Never overwrites values you've changed.
// Run: npm run db:seed   (also runs automatically after `npm run db:reset`)
import 'dotenv/config';
import { db } from '../src/lib/db';
import { DEFAULT_SETTINGS } from '../src/server/settings';
import type { Prisma } from '../src/generated/prisma/client';

async function main() {
  let added = 0;
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const existing = await db.setting.findUnique({ where: { key } });
    if (existing) continue;
    await db.setting.create({ data: { key, value: value as Prisma.InputJsonValue } });
    added++;
    console.log(`  + ${key} = ${JSON.stringify(value)}`);
  }
  console.log(added ? `Added ${added} setting(s).` : 'All settings already exist; nothing changed.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
