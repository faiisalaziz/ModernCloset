import type { Page } from '@playwright/test';
import { ADDRESS } from '../data';
import { addToBag, expect, test, waitForEmail } from '../support/test';

/** Fills the guest checkout form and places the order; ends on the order page. */
async function guestCheckout(page: Page, email: string) {
  await page.goto('/checkout');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mobile number').fill(ADDRESS.phone);
  await page.getByLabel('Full name').fill(ADDRESS.fullName);
  await page.getByLabel('Phone', { exact: true }).fill(ADDRESS.phone);
  await page.getByLabel('House no., building, street').fill(ADDRESS.line1);
  await page.getByLabel('City').fill(ADDRESS.city);
  await page.getByLabel('State').selectOption(ADDRESS.state);
  await page.getByLabel('Pincode').fill(ADDRESS.pincode);
  const place = page.getByRole('button', { name: /^Place order · ₹/ });
  await expect(place).toBeEnabled();
  await place.click();
  await page.waitForURL(/\/order\/WEB-\d{4}-\d+/);
}

test.describe('guest checkout and payment @mobile', () => {
  test('a guest pays successfully and gets the confirmation email', async ({ page }) => {
    const email = `guest-${Date.now()}@example.com`;
    await addToBag(page, 'e2e-crew-tee', 'S');
    await guestCheckout(page, email);

    await page.getByRole('button', { name: /^Pay ₹/ }).click();
    await page.getByRole('dialog', { name: 'Fake Razorpay' }).getByRole('button', { name: 'Pay' }).click();
    await expect(page.getByText('Payment received. Thank you!')).toBeVisible();
    await page.reload();
    await expect(page.getByText(/paid/i).first()).toBeVisible();
    // The guest's private link works and the bag is now empty.
    await page.goto('/cart');
    await expect(page.getByRole('heading', { name: 'Your bag is empty' })).toBeVisible();

    const mail = await waitForEmail(page, email, /order|confirm/i);
    expect(mail.text).toContain('E2E Crew Tee');
  });

  test('a failed payment can be retried and then succeeds', async ({ page }) => {
    await addToBag(page, 'e2e-crew-tee', 'M');
    await guestCheckout(page, `retry-${Date.now()}@example.com`);

    await page.getByRole('button', { name: /^Pay ₹/ }).click();
    const fake = page.getByRole('dialog', { name: 'Fake Razorpay' });
    await fake.getByRole('button', { name: 'Fail' }).click();
    await expect(page.getByText(/Payment failed:/)).toBeVisible();
    await fake.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('button', { name: /^Retry payment · ₹/ }).click();
    await page.getByRole('dialog', { name: 'Fake Razorpay' }).getByRole('button', { name: 'Pay' }).click();
    await expect(page.getByText('Payment received. Thank you!')).toBeVisible();
  });
});
