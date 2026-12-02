// Local PostgreSQL for development: no account, no install.
//   npm run db:local      (leave it running while you use `npm run dev`; Ctrl+C stops it)
//
// Data lives in %LOCALAPPDATA%\modern-closet\pgdata (outside OneDrive, so it isn't synced).
// Creates two databases: modern_closet (the site) and modern_closet_test (automated tests).
// For the live site use a hosted database (e.g. Neon) instead.
import 'dotenv/config';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const PORT = Number(process.env.LOCAL_DB_PORT ?? 5433);
const PASSWORD = process.env.LOCAL_DB_PASSWORD;
const DATA_DIR = join(process.env.LOCALAPPDATA ?? join(homedir(), '.local', 'share'), 'modern-closet', 'pgdata');
const DATABASES = ['modern_closet', 'modern_closet_test'];

async function main() {
  if (!PASSWORD) throw new Error('Set LOCAL_DB_PASSWORD in .env first (any long random text).');
  mkdirSync(join(DATA_DIR, '..'), { recursive: true });

  const pg = new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    user: 'postgres',
    password: PASSWORD,
    port: PORT,
    persistent: true,
    // UTF-8 like Neon; Windows would otherwise default to WIN1252 and reject ₹ or ─.
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
  });
  if (!existsSync(join(DATA_DIR, 'PG_VERSION'))) {
    console.log(`Creating a new local database in ${DATA_DIR} …`);
    await pg.initialise();
  }
  await pg.start();

  for (const name of DATABASES) {
    try {
      await pg.createDatabase(name);
      console.log(`  + created database ${name}`);
    } catch {
      // already exists
    }
  }
  console.log(`\nLocal PostgreSQL is running on localhost:${PORT}. Leave this window open; press Ctrl+C to stop.\n`);

  const stop = async () => {
    console.log('\nStopping local PostgreSQL…');
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  setInterval(() => {}, 1 << 30); // keep running
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
