import 'dotenv/config';
import { defineConfig, devices } from '@playwright/test';
import { appEnv, E2E } from './e2e/env';

// End-to-end tests. Run with:  npm run e2e   (prepares the database and build, then runs this)
// Locally it drives your installed Chrome; CI installs Playwright's Chromium.
const ci = !!process.env.CI;
const chrome = ci ? {} : { channel: 'chrome' as const };

export default defineConfig({
  testDir: './e2e/specs',
  outputDir: 'test-results',
  // Journeys share one database and change stock and orders: run them one after another.
  fullyParallel: false,
  workers: 1,
  retries: ci ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  forbidOnly: ci,
  reporter: ci ? [['github'], ['html', { open: 'never' }], ['list']] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: E2E.appUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    // Skip the landing page's 5.6 s intro animation.
    reducedMotion: 'reduce',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...chrome } },
    // The core shopping path again at phone size (tests tagged @mobile).
    { name: 'mobile', use: { ...devices['Pixel 7'], ...chrome }, grep: /@mobile/ },
  ],
  webServer: [
    {
      command: 'npx tsx e2e/fakes/server.ts',
      url: `${E2E.fakeUrl}/_e2e/health`,
      reuseExistingServer: !ci,
      stdout: 'pipe',
    },
    {
      command: `npx next start -p ${E2E.appPort}`,
      url: `${E2E.appUrl}/api/health`,
      env: { ...appEnv(), NEXT_DIST_DIR: '.next-e2e' },
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
    },
  ],
});
