import { join } from 'node:path';
import { USERS } from '../data';
import { guestOrder } from '../support/flows';
import { expect, installFakes, login, test } from '../support/test';

test.describe('admin', () => {
  test('create a product with variants and a photo, publish it, and find it in the shop', async ({ page }) => {
    test.slow();
    const name = `E2E Linen Overshirt ${Date.now()}`;
    await login(page, USERS.admin);
    await page.goto('/admin/products/new');
    await page.getByLabel('Product name').fill(name);
    await page.getByLabel('Category').selectOption({ label: 'Shirts' });
    await page.getByRole('button', { name: 'Create draft' }).click();
    await page.waitForURL(/\/admin\/products\/[^/]+\?created=1/);

    // Variants: Navy in M and L.
    await page.getByRole('button', { name: 'Navy', exact: true }).click();
    await page.getByRole('button', { name: 'M', exact: true }).click();
    await page.getByRole('button', { name: 'L', exact: true }).click();
    await page.getByRole('button', { name: 'Generate variants' }).click();
    for (const size of ['M', 'L']) {
      await page.getByLabel(`MRP for Navy ${size}`).fill('2499');
      await page.getByLabel(`Price for Navy ${size}`).fill('1999');
      await page.getByLabel(`Stock for Navy ${size}`).fill('10');
    }
    await page.getByLabel('HSN code').fill('6205');
    await page.getByLabel('…or a note').fill('Relaxed fit; size down for a closer fit.');
    await page.getByRole('button', { name: 'Save changes' }).click();
    // Saved for real: after a reload the prices are still there.
    await expect(async () => {
      await page.reload();
      await expect(page.getByLabel('Price for Navy M')).toHaveValue('1999', { timeout: 2000 });
    }).toPass({ timeout: 20_000 });

    // A photo (uploaded to the fake Cloudinary, checked by the server, then attached).
    await page.locator('input[type=file]').setInputFiles(join(process.cwd(), 'public', 'demo', 'tile-trousers.jpg'));
    await expect(page.getByLabel('Alt text for image 1')).toBeVisible({ timeout: 20_000 });

    // Publish.
    await page.reload();
    await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('PUBLISHED');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(async () => {
      await page.reload();
      await expect(page.getByText('Status: published')).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });

    // The shop's catalogue cache refreshes in the background: the first visit after publishing may still
    // be the old list, as for a real shopper.
    await expect(async () => {
      await page.goto('/shop/shirts');
      await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await page.getByRole('link', { name: new RegExp(name) }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page.getByText('₹1,999').first()).toBeVisible();
  });

  test('receive an order, ship it with tracking, and refund part of it', async ({ page, browser }) => {
    test.slow(); // a whole guest purchase, then the admin steps
    // A customer (in their own browser) orders and pays.
    const shopperContext = await browser.newContext();
    await installFakes(shopperContext);
    const shopper = await shopperContext.newPage();
    const orderNumber = await guestOrder(shopper, 'e2e-oxford-shirt', 'L');
    await shopperContext.close();

    await login(page, USERS.admin);
    await page.goto('/admin/orders');
    await page.getByRole('link', { name: orderNumber }).click();
    await expect(page.getByText(/paid/i).first()).toBeVisible();

    await page.getByRole('button', { name: 'Start packing' }).click();
    await expect(page.getByText('Paid → Being packed')).toBeVisible();
    await page.getByText('Mark shipped…').click();
    await page.getByLabel('Courier').fill('Delhivery');
    await page.getByLabel('Tracking (AWB) number').fill('E2E9876543IN');
    await page.getByRole('button', { name: 'Mark shipped' }).click();
    await expect(page.getByText('E2E9876543IN').first()).toBeVisible();

    // Partial refund of ₹500; the fake Razorpay settles it by webhook.
    const refund = page.getByRole('region', { name: 'Refund' });
    await refund.getByText('Refund…').click();
    await refund.getByRole('textbox', { name: 'Amount ₹' }).fill('500');
    await refund.getByRole('textbox', { name: 'Reason' }).fill('Late delivery goodwill');
    await refund.getByRole('button', { name: 'Issue refund' }).click();
    await expect(async () => {
      await page.reload();
      await expect(page.getByText(/₹500/).first()).toBeVisible();
      await expect(page.getByText(/processed/i).first()).toBeVisible();
    }).toPass({ timeout: 20_000 });
  });

  test('adjust stock with a reason and see it in the history', async ({ page }) => {
    await login(page, USERS.admin);
    await page.goto('/admin/inventory?q=E2E-E2E-CREW-TEE-S');
    await page.getByRole('button', { name: 'Adjust' }).first().click();
    await page.getByRole('textbox', { name: 'Units' }).fill('5');
    await page.getByLabel('Note (optional)').fill('Supplier delivery 42');
    await page.getByRole('button', { name: 'Save change' }).click();
    await page.getByRole('link', { name: 'History' }).first().click();
    await expect(page.getByText('Supplier delivery 42').first()).toBeVisible();
  });
});
