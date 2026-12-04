import type { Page } from '@playwright/test';
import { expect, test } from '../support/test';

/** Sections below the fold are drawn lazily (content-visibility) and grow when first drawn; scroll through the
 *  page once so the layout has settled before measuring or clicking. */
async function settleLayout(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 500) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    }
  });
}

test.describe('homepage strips and Shop Now @mobile', () => {
  test('strips render real products, move, and pause on hover', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' }); // the config turns motion off for every other test
    await page.goto('/');
    const tracks = page.locator('[data-strip-track]');
    await expect(tracks.first()).toBeAttached();
    expect(await tracks.count()).toBeGreaterThanOrEqual(2);

    // The PANTS strip: heading + View all to the category.
    const pants = page.getByRole('region', { name: 'Pants' });
    await expect(pants.getByRole('link', { name: /View all/ })).toHaveAttribute('href', '/shop/bottoms');
    await expect(pants.locator('ul:not([aria-hidden]) a[href^="/product/e2e-"]').first()).toBeAttached();

    // The duplicate copy is hidden from assistive tech and the keyboard.
    await expect(tracks.first().locator('ul[aria-hidden="true"] a').first()).toHaveAttribute('tabindex', '-1');

    // It moves, and stops while the pointer is over it.
    const track = pants.locator('[data-strip-track]');
    // With motion on, the landing intro holds the page still for a few seconds; scroll once it lets go.
    await expect
      .poll(
        async () => {
          await settleLayout(page);
          return track.evaluate((el) => {
            el.scrollIntoView({ block: 'center', behavior: 'instant' });
            const r = el.getBoundingClientRect();
            return r.top >= 0 && r.bottom <= innerHeight;
          });
        },
        { timeout: 20_000 },
      )
      .toBe(true);
    await expect.poll(() => track.evaluate((el) => getComputedStyle(el).animationName)).not.toBe('none');
    await expect.poll(() => track.evaluate((el) => getComputedStyle(el).animationPlayState)).toBe('running');
    await track.hover({ force: true });
    await expect.poll(() => track.evaluate((el) => getComputedStyle(el).animationPlayState)).toBe('paused');
  });

  test('with reduced motion the strip stands still, and a card opens its product page', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const pants = page.getByRole('region', { name: 'Pants' });
    const track = pants.locator('[data-strip-track]');
    await expect.poll(() => track.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');

    const card = pants.locator('ul:not([aria-hidden]) a').first();
    const href = await card.getAttribute('href');
    expect(href).toMatch(/^\/product\/e2e-/);
    await settleLayout(page);
    await card.click();
    await page.waitForURL(`**${href}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('Shop Now under the hero goes to the shop', async ({ page }) => {
    await page.goto('/');
    const shopNow = page.locator('.hero__shopnow');
    await expect(shopNow).toBeVisible({ timeout: 15_000 }); // fades in after the intro
    await shopNow.click();
    await page.waitForURL('**/shop');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('shop');
  });
});
