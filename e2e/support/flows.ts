import type { Page } from '@playwright/test';
import { ADDRESS } from '../data';
import { addToBag, expect } from './test';

/** Fills the guest checkout form and places the order; ends on the order page. Returns the order number. */
export async function guestCheckout(page: Page, email: string, pincode = ADDRESS.pincode): Promise<string> {
  await page.goto('/checkout');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mobile number').fill(ADDRESS.phone);
  await page.getByLabel('Full name').fill(ADDRESS.fullName);
  await page.getByLabel('Phone', { exact: true }).fill(ADDRESS.phone);
  await page.getByLabel('House no., building, street').fill(ADDRESS.line1);
  await page.getByLabel('City').fill(ADDRESS.city);
  await page.getByLabel('State').selectOption(ADDRESS.state);
  await page.getByLabel('Pincode').fill(pincode);
  const place = page.getByRole('button', { name: /^Place order · ₹/ });
  await expect(place).toBeEnabled();
  await place.click();
  await page.waitForURL(/\/order\/WEB-\d{4}-\d+/);
  return page.url().match(/(WEB-\d{4}-\d+)/)![1]!;
}

/** Pays the order shown on the page through the fake Razorpay window. */
export async function payNow(page: Page) {
  await page.getByRole('button', { name: /^(Pay|Retry payment) · ?₹|^Pay ₹/ }).click();
  await page.getByRole('dialog', { name: 'Fake Razorpay' }).getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByText('Payment received. Thank you!')).toBeVisible();
}

/** A guest buys one item and pays: returns the order number. */
export async function guestOrder(page: Page, slug: string, size: string, email = `guest-${Date.now()}@example.com`) {
  await addToBag(page, slug, size);
  const orderNumber = await guestCheckout(page, email);
  await payNow(page);
  return orderNumber;
}
