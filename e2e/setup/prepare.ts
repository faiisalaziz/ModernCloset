// Prepares a clean end-to-end run:  npm run e2e  (calls this, then Playwright)
//   1. creates the e2e database if it doesn't exist (local Postgres or the CI service),
//   2. wipes it, applies every migration, runs the normal seed and the e2e fixtures,
//   3. builds the app with the test settings into .next-e2e (skip with E2E_SKIP_BUILD=1).
// It refuses any database that isn't named *_e2e on localhost/127.0.0.1, so it can never touch real data.
import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import pg from 'pg';
import { appEnv, E2E } from '../env';

const url = new URL(E2E.databaseUrl);
const dbName = url.pathname.slice(1);
if (!dbName.endsWith('_e2e') || !['localhost', '127.0.0.1'].includes(url.hostname)) {
  console.error(`Refusing: the e2e database must be named *_e2e on localhost (got ${url.hostname}/${dbName}).`);
  process.exit(1);
}

function run(cmd: string, env: Record<string, string>) {
  const r = spawnSync(cmd, { stdio: 'inherit', shell: true, env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`Failed: ${cmd}`);
}

async function main() {
  // 1. Create the database if missing.
  const admin = new pg.Client({ connectionString: Object.assign(new URL(E2E.databaseUrl), { pathname: '/postgres' }).toString() });
  await admin.connect();
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (!exists.rowCount) await admin.query(`CREATE DATABASE "${dbName}" ENCODING 'UTF8' TEMPLATE template0`);
  await admin.end();

  // 2. Wipe and rebuild.
  const db = new pg.Client({ connectionString: E2E.databaseUrl });
  await db.connect();
  await db.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await db.end();
  const env = appEnv();
  run('npx prisma migrate deploy', env);
  run('npx tsx prisma/seed.ts', env);
  run('npx tsx e2e/setup/fixtures.ts', env);

  // Next's data cache (unstable_cache, fetch cache) would otherwise serve pages built from the previous
  // run's data after the database was wiped. Keep the compiler cache (turbopack) for fast rebuilds.
  rmSync('.next-e2e/cache/fetch-cache', { recursive: true, force: true });
  rmSync('.next-e2e/cache/images', { recursive: true, force: true });

  // Fresh email capture file.
  mkdirSync('.e2e', { recursive: true });
  rmSync(E2E.emailFile, { force: true });

  // 3. Build with the test settings (NEXT_PUBLIC_ values are baked in at build time).
  if (process.env.E2E_SKIP_BUILD !== '1' && !process.argv.includes('--skip-build')) run('npx next build', { ...env, NEXT_DIST_DIR: '.next-e2e' });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
