import type { Page } from '@playwright/test';
import { ADDRESS, USERS } from '../data';
import { addToBag, expect, login, test } from '../support/test';

/** Logged-in checkout with a new address, then pay through the fake Razorpay. Returns the order number. */
async function checkoutAndPay(page: Page): Promise<string> {
  await page.goto('/checkout');
  await page.getByLabel('Mobile number').fill(ADDRESS.phone);
  const fullName = page.getByLabel('Full name');
  if (await fullName.isVisible()) {
    await fullName.fill(ADDRESS.fullName);
    await page.getByLabel('Phone', { exact: true }).fill(ADDRESS.phone);
    await page.getByLabel('House no., building, street').fill(ADDRESS.line1);
    await page.getByLabel('City').fill(ADDRESS.city);
    await page.getByLabel('State').selectOption(ADDRESS.state);
    await page.getByLabel('Pincode').fill(ADDRESS.pincode);
  }
  await page.getByRole('button', { name: /^Place order · ₹/ }).click();
  await page.waitForURL(/\/order\/(WEB-\d{4}-\d+)/);
  const orderNumber = page.url().match(/(WEB-\d{4}-\d+)/)![1]!;
  await page.getByRole('button', { name: /^Pay ₹/ }).click();
  await page.getByRole('dialog', { name: 'Fake Razorpay' }).getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByText('Payment received. Thank you!')).toBeVisible();
  return orderNumber;
}

test.describe('customer account', () => {
  test('the guest bag is merged into the account after login', async ({ page }) => {
    await addToBag(page, 'e2e-oxford-shirt', 'L');
    await login(page, USERS.merger);
    await page.goto('/cart');
    await expect(page.getByRole('link', { name: 'E2E Oxford Shirt' })).toBeVisible();
    await expect(page.getByRole('main').getByText('Size L · Navy')).toBeVisible();
  });

  test('a paid order appears in the account order history', async ({ page }) => {
    await login(page, USERS.customer);
    await addToBag(page, 'e2e-oxford-shirt', 'M');
    const orderNumber = await checkoutAndPay(page);
    await page.goto('/account/orders');
    await expect(page.getByText(orderNumber)).toBeVisible();
    await page.getByRole('link', { name: new RegExp(orderNumber) }).first().click();
    await expect(page.getByRole('heading', { name: new RegExp(orderNumber) })).toBeVisible();
    await expect(page.getByText('E2E Oxford Shirt').first()).toBeVisible();
  });

  test('a paid order can be cancelled before it is packed', async ({ page }) => {
    await login(page, USERS.canceller);
    await addToBag(page, 'e2e-crew-tee', 'S');
    const orderNumber = await checkoutAndPay(page);
    await page.goto(`/account/orders/${orderNumber}`);
    await page.getByRole('button', { name: 'Cancel order' }).click();
    await page.getByLabel('Reason (optional)').fill('Ordered the wrong colour');
    await page.getByRole('button', { name: 'Yes, cancel order' }).click();
    await expect(page.getByText(/cancelled/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
  });

  test('a delivered order can be returned for a refund', async ({ page }) => {
    await login(page, USERS.returner);
    await page.goto('/account/orders');
    await page.getByRole('link', { name: /WEB-\d{4}-\d+/ }).first().click();
    await page.getByRole('link', { name: 'Return or exchange' }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByLabel('Reason', { exact: true }).selectOption({ index: 1 });
    await page.getByRole('radio', { name: /Refund to my original payment method/ }).check();
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.getByRole('heading', { name: /Request .* sent/ })).toBeVisible();
  });
});
