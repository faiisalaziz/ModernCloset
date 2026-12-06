import { ADDRESS, UNSERVICEABLE_PINCODE, USERS } from '../data';
import { E2E } from '../env';
import { addToBag, expect, login, test } from '../support/test';

test.describe('things that must be refused', () => {
  test('an unserviceable pincode blocks checkout with a clear message', async ({ page }) => {
    await addToBag(page, 'e2e-crew-tee', 'S');
    await page.goto('/checkout');
    await page.getByLabel('Email', { exact: true }).fill(`nopin-${Date.now()}@example.com`);
    await page.getByLabel('Mobile number').fill(ADDRESS.phone);
    await page.getByLabel('Full name').fill(ADDRESS.fullName);
    await page.getByLabel('Phone', { exact: true }).fill(ADDRESS.phone);
    await page.getByLabel('House no., building, street').fill(ADDRESS.line1);
    await page.getByLabel('City').fill('Agartala');
    await page.getByLabel('State').selectOption('Tripura');
    await page.getByLabel('Pincode').fill(UNSERVICEABLE_PINCODE);
    await expect(page.getByText(/don’t deliver/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Place order/ })).toBeDisabled();
  });

  test('a sold-out size can’t be added to the bag', async ({ page }) => {
    await page.goto('/product/e2e-crew-tee');
    const soldOut = page.getByRole('button', { name: /^Size L, sold out/ });
    await expect(soldOut).toHaveAttribute('aria-disabled', 'true');
    await soldOut.click({ force: true }); // a shopper tapping it anyway
    await expect(soldOut).toHaveAttribute('aria-pressed', 'false');
  });

  test('a tampered price in a bag request is rejected and the total is unchanged', async ({ page }) => {
    await addToBag(page, 'e2e-oxford-shirt', 'M');
    const before = await (await page.request.get('/api/cart')).json();
    const line = before.cart.lines.find((l: { productName: string }) => l.productName === 'E2E Oxford Shirt');
    const headers = { origin: E2E.appUrl, 'content-type': 'application/json' };

    const tampered = await page.request.post('/api/cart/items', { headers, data: { variantId: line.variantId, quantity: 1, price: 100 } });
    expect(tampered.status()).toBe(400);
    const quote = await page.request.post('/api/checkout/quote', { headers, data: { pincode: '560001', total: 1 } });
    expect(quote.status()).toBe(400);

    const after = await (await page.request.get('/api/cart')).json();
    expect(after.cart.total).toBe(before.cart.total);
    expect(after.cart.lines.find((l: { variantId: string }) => l.variantId === line.variantId).unitPrice).toBe(199_900);
  });

  test('an expired coupon is refused', async ({ page }) => {
    await addToBag(page, 'e2e-oxford-shirt', 'L');
    await page.goto('/cart');
    await page.getByRole('main').getByLabel('Coupon code').fill('E2EOLD');
    await page.getByRole('main').getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('main').getByText(/expired|no longer|isn’t valid|ended/i).first()).toBeVisible();
    await expect(page.getByRole('main').getByText('E2EOLD', { exact: true })).toHaveCount(0);
  });

  test('staff can’t open Settings', async ({ page }) => {
    await login(page, USERS.staff);
    await page.goto('/admin/settings');
    await expect(page).toHaveURL(/\/admin\/forbidden/);
    // And the settings API refuses too.
    expect((await page.request.get('/api/admin/settings')).status()).toBe(403);
  });

  test('a customer can’t open the admin', async ({ page }) => {
    await login(page, USERS.customer);
    await page.goto('/admin');
    await expect(page).not.toHaveURL(/\/admin/);
    expect((await page.request.get('/api/admin/ping')).status()).toBe(403);
  });

  test('a webhook with a forged signature is rejected', async ({ page }) => {
    const res = await page.request.post('/api/webhooks/razorpay', {
      headers: { 'content-type': 'application/json', 'x-razorpay-signature': 'f'.repeat(64), 'x-razorpay-event-id': `evt_forged_${Date.now()}` },
      data: JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_forged', order_id: 'order_x', amount: 1, currency: 'INR', status: 'captured' } } } }),
    });
    expect(res.status()).toBe(400);
  });

  test('a blocked account can’t log in, nor check out as a guest with its email', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill(USERS.blocked.email);
    await page.getByLabel('Password', { exact: true }).fill(USERS.blocked.password);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByText('This account has been disabled. Please contact support.')).toBeVisible();

    await addToBag(page, 'e2e-crew-tee', 'M');
    await page.goto('/checkout');
    await page.getByLabel('Email', { exact: true }).fill(USERS.blocked.email);
    await page.getByLabel('Mobile number').fill(ADDRESS.phone);
    await page.getByLabel('Full name').fill(ADDRESS.fullName);
    await page.getByLabel('Phone', { exact: true }).fill(ADDRESS.phone);
    await page.getByLabel('House no., building, street').fill(ADDRESS.line1);
    await page.getByLabel('City').fill(ADDRESS.city);
    await page.getByLabel('State').selectOption(ADDRESS.state);
    await page.getByLabel('Pincode').fill(ADDRESS.pincode);
    await page.getByRole('button', { name: /^Place order · ₹/ }).click();
    await expect(page.getByText('This email address can’t place orders. Please contact us.')).toBeVisible();
  });
});
