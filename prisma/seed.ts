// Fills in starter data that doesn't exist yet. Never overwrites anything you've changed.
// Run: npm run db:seed   (also runs automatically after `npm run db:reset`)
import 'dotenv/config';
import { db } from '../src/lib/db';
import { DEFAULT_SETTINGS } from '../src/server/settings';
import type { Prisma } from '../src/generated/prisma/client';

const CATEGORIES = [
  { name: 'Jackets', slug: 'jackets' },
  { name: 'Tees', slug: 'tees' },
  { name: 'Shirts', slug: 'shirts' },
  { name: 'Bottoms', slug: 'bottoms' },
  { name: 'Accessories', slug: 'accessories' },
];

// Starter palette; the hero jacket colours plus menswear basics.
const COLORS = [
  { name: 'Black', hex: '#1d1d1b' },
  { name: 'White', hex: '#f5f5f0' },
  { name: 'Navy', hex: '#1f2a44' },
  { name: 'Charcoal', hex: '#3a3a3c' },
  { name: 'Grey', hex: '#8a8a8a' },
  { name: 'Beige', hex: '#d8c8a8' },
  { name: 'Olive', hex: '#556b2f' },
  { name: 'Brown', hex: '#6b4a2f' },
  { name: 'Ember', hex: '#e8641c' },
  { name: 'Cobalt', hex: '#2f62d6' },
  { name: 'Forest', hex: '#2e7d4f' },
  { name: 'Crimson', hex: '#cf2f3c' },
  { name: 'Plum', hex: '#7b3fb0' },
];

async function main() {
  let added = 0;
  const log = (s: string) => {
    added++;
    console.log(`  + ${s}`);
  };

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (await db.setting.findUnique({ where: { key } })) continue;
    await db.setting.create({ data: { key, value: value as Prisma.InputJsonValue } });
    log(`setting ${key}`);
  }

  for (const [i, c] of CATEGORIES.entries()) {
    if (await db.category.findUnique({ where: { slug: c.slug } })) continue;
    await db.category.create({ data: { ...c, sortOrder: i } });
    log(`category ${c.name}`);
  }

  for (const c of COLORS) {
    if (await db.color.findUnique({ where: { name: c.name } })) continue;
    await db.color.create({ data: c });
    log(`colour ${c.name}`);
  }

  console.log(added ? `Added ${added} item(s).` : 'Everything already exists; nothing changed.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
