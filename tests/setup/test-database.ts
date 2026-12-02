// Runs once before the database tests: checks they point at the separate test
// database and brings it up to date with every migration.
import { spawnSync } from 'node:child_process';

export default function setup() {
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Database tests only run against a separate test database ' +
        '(e.g. a Neon branch called "test"). Add its direct connection string to .env. See .env.example.',
    );
  }
  // Same server AND same database name = same database (dev and test may share a host).
  const id = (u: string) => {
    const url = new URL(u);
    return `${url.host}${url.pathname}`;
  };
  const same = (a?: string) => !!a && id(a) === id(testUrl);
  if (same(process.env.DATABASE_URL) || same(process.env.DIRECT_URL)) {
    throw new Error('TEST_DATABASE_URL points at the same database as DATABASE_URL/DIRECT_URL. Use a separate test branch.');
  }

  const result = spawnSync('npx', ['prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DIRECT_URL: testUrl },
    stdio: 'inherit',
    shell: true,
  });
  if (result.status !== 0) throw new Error('Applying migrations to the test database failed.');
}
