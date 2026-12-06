// Run a database command against staging or production from your computer, safely.
//
//   npm run env -- staging npx prisma migrate deploy
//   npm run env -- production npx prisma migrate deploy
//   npm run env -- production npm run db:seed
//   npm run env -- production npm run create-admin
//
// Reads .env.staging.remote or .env.production.remote (git-ignored; copy the values from your host), shows which
// database host it will touch (never passwords) and, for production, asks you to type "production" first.
//
// Why ".remote" and not ".local": Next.js loads .env.production.local automatically on every `next build` /
// `next start` (NODE_ENV=production), so a local build would quietly connect to the live database and pick up its
// secrets. Next.js never reads .env.*.remote.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parse } from 'dotenv';

const [target, ...command] = process.argv.slice(2);
if ((target !== 'staging' && target !== 'production') || command.length === 0) {
  console.error('Usage: npm run env -- <staging|production> <command…>   e.g. npm run env -- staging npx prisma migrate deploy');
  process.exit(1);
}
const file = `.env.${target}.remote`;
const oldName = `.env.${target}.local`;
if (existsSync(oldName)) {
  // Next.js would load it into local production builds: refuse until it is renamed.
  console.error(`Found ${oldName}. Next.js loads that file into local builds (they would use the ${target} database).`);
  console.error(`Rename it to ${file}${existsSync(file) ? ' (or delete it: ' + file + ' already exists)' : ''}, then run this again.`);
  process.exit(1);
}
if (!existsSync(file)) {
  console.error(`${file} not found. Create it with that environment's DATABASE_URL, DIRECT_URL and APP_ENV (see DEPLOY.md).`);
  process.exit(1);
}
const vars = parse(readFileSync(file));
if (vars.APP_ENV !== target) {
  console.error(`${file} says APP_ENV="${vars.APP_ENV ?? ''}", expected "${target}". Refusing, to avoid touching the wrong database.`);
  process.exit(1);
}
const host = (url: string | undefined) => {
  try {
    return url ? new URL(url).host : '(not set)';
  } catch {
    return '(unreadable)';
  }
};
console.log(`\nTarget: ${target.toUpperCase()}`);
console.log(`  database (pooled): ${host(vars.DATABASE_URL)}`);
console.log(`  database (direct): ${host(vars.DIRECT_URL)}`);
console.log(`  command: ${command.join(' ')}\n`);

if (target === 'production') {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question('Type "production" to continue: ');
  rl.close();
  if (answer.trim() !== 'production') {
    console.log('Cancelled. Nothing was run.');
    process.exit(1);
  }
}

// The target's variables override anything from your local .env.
const result = spawnSync(command[0]!, command.slice(1), { stdio: 'inherit', shell: true, env: { ...process.env, ...vars, DOTENV_CONFIG_OVERRIDE: 'false' } });
process.exit(result.status ?? 1);
