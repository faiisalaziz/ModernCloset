import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const alias = { '@': fileURLToPath(new URL('./src', import.meta.url)) };

export default defineConfig({
  resolve: { alias },
  test: {
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // npm run test:coverage → coverage of the money code (cart, checkout, payments, refunds, coupons, orders).
    coverage: {
      provider: 'v8',
      include: ['src/server/cart/**', 'src/server/checkout/**', 'src/server/payments/**', 'src/server/coupons/**', 'src/lib/coupons/**', 'src/server/orders/**', 'src/lib/orders/**', 'src/server/returns/**', 'src/lib/returns/**', 'src/lib/money.ts', 'src/server/tax/**'],
      exclude: ['**/*.tsx'],
      reporter: ['text-summary', 'text', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
    },
    projects: [
      // Pure logic, no database.
      { resolve: { alias }, test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
      // Database tests: run against TEST_DATABASE_URL only, never the dev database.
      {
        resolve: { alias },
        test: {
          name: 'db',
          include: ['tests/db/**/*.test.ts', 'tests/auth/**/*.test.ts'],
          globalSetup: ['tests/setup/test-database.ts'],
          env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? '' },
          fileParallelism: false, // files share one database
          // Let Vite resolve next-auth's extension-less imports of "next/server".
          server: { deps: { inline: ['next-auth', '@auth/core'] } },
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
