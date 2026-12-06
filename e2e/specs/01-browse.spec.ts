import { addToBag, expect, test } from '../support/test';

test.describe('browsing @mobile', () => {
  test('browse the shop and filter by size', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('region', { name: /Outerwear for every day/ }).getByRole('link', { name: 'Shop now' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('shop');
    await expect(page.getByRole('link', { name: /E2E Crew Tee/ })).toBeVisible();

    // Filter: size S only, via the URL the filter form builds.
    await page.goto('/shop?size=S');
    await expect(page.getByRole('link', { name: /E2E Crew Tee/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /E2E Oxford Shirt/ })).toHaveCount(0); // has no S

    // Category page.
    await page.goto('/shop/shirts');
    await expect(page.getByRole('link', { name: /E2E Oxford Shirt/ })).toBeVisible();
  });

  test('open a product, choose a size and add it to the bag', async ({ page }) => {
    await addToBag(page, 'e2e-crew-tee', 'M');
    await page.goto('/cart');
    await expect(page.getByRole('link', { name: 'E2E Crew Tee' })).toBeVisible();
    await expect(page.getByRole('main').getByText('Size M · Black')).toBeVisible();
  });
});
