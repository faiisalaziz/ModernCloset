// Playwright test with the shop's helpers:
//  - every page gets the fake Razorpay checkout window instead of the real script (no network to Razorpay),
//  - login(), emails() (captured by the app), cron() and a fake-Razorpay state reader.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { E2E } from '../env';

const CHECKOUT_JS = readFileSync(join(process.cwd(), 'e2e', 'fakes', 'checkout.js'), 'utf8');

export type CapturedEmail = { to: string; subject: string; text: string; html: string | null; at: string };

/** Fake Razorpay checkout for a browser context (applied to every test's own context automatically). */
export async function installFakes(context: BrowserContext) {
    await context.route('https://checkout.razorpay.com/v1/checkout.js', (route) => route.fulfill({ contentType: 'application/javascript', body: CHECKOUT_JS }));
    // The fake window "pays" here; forward to the fake Razorpay (the CSP only allows api.razorpay.com).
    await context.route('https://api.razorpay.com/_e2e/pay', async (route) => {
      const res = await fetch(`${E2E.fakeUrl}/_e2e/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: route.request().postData() ?? '{}' });
      await route.fulfill({ status: res.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await res.text() });
    });
    // Anything else from Razorpay (risk scripts, logos) is not needed in tests.
    await context.route(/https:\/\/(cdn|lumberjack)\.razorpay\.com\/.*/, (route) => route.fulfill({ status: 204, body: '' }));
}

export const test = base.extend({
  context: async ({ context }, provide) => {
    await installFakes(context);
    await provide(context);
  },
});
export { expect };

export async function login(page: Page, user: { email: string; password: string }) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

/** Emails the app "sent" (captured to a file), optionally only to one address. */
export function emails(to?: string): CapturedEmail[] {
  let raw = '';
  try {
    raw = readFileSync(E2E.emailFile, 'utf8');
  } catch {
    return [];
  }
  const all = raw
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as CapturedEmail);
  return to ? all.filter((e) => e.to.toLowerCase() === to.toLowerCase()) : all;
}

/** Waits for an email whose subject matches (emails go out through the outbox job). */
export async function waitForEmail(page: Page, to: string, subject: RegExp, timeoutMs = 20_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const found = emails(to).find((e) => subject.test(e.subject));
    if (found) return found;
    if (Date.now() > until) throw new Error(`No email "${subject}" to ${to}. Got: ${emails(to).map((e) => e.subject).join(' | ') || 'none'}`);
    await cron(page, 'send-emails');
    await page.waitForTimeout(500);
  }
}

/** Runs a background job now, the way Vercel Cron would. */
export async function cron(page: Page, job: 'send-emails' | 'expire-orders' | 'reconcile' | 'housekeeping') {
  const res = await page.request.get(`/api/cron/${job}`, { headers: { authorization: `Bearer ${E2E.cronSecret}` } });
  expect(res.ok()).toBe(true);
}

/** Picks a size on the product page and adds it to the bag. */
export async function addToBag(page: Page, slug: string, size: string) {
  await page.goto(`/product/${slug}`);
  await page.getByRole('button', { name: new RegExp(`^Size ${size}\\b`) }).click();
  await page.getByRole('button', { name: 'Add to bag' }).first().click();
  await expect(page.getByText('Added to your bag.').first()).toBeVisible();
}
