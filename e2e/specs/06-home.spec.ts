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
    // Category strips move; the newest products sit in the New arrivals row above them (real products, no copies).
    expect(await tracks.count()).toBeGreaterThanOrEqual(1);
    const newIn = page.getByRole('region', { name: 'New arrivals' });
    await expect(newIn.locator('a[href^="/product/e2e-"]').first()).toBeAttached();

    // The PANTS strip: heading + View all to the category.
    const pants = page.getByRole('region', { name: 'Pants' });
    await expect(pants.getByRole('link', { name: /View all/ })).toHaveAttribute('href', '/shop/bottoms');
    await expect(pants.locator('ul:not([aria-hidden]) a[href^="/product/e2e-"]').first()).toBeAttached();

    // The duplicate copy is hidden from assistive tech and the keyboard.
    await expect(tracks.first().locator('ul[aria-hidden="true"] a').first()).toHaveAttribute('tabindex', '-1');

    // It moves, and stops while the pointer is over it.
    const track = pants.locator('[data-strip-track]');
    // Scroll the strip into view once the page has settled (lazy sections grow when first drawn).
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

  test('Shop now in the hero goes to the shop', async ({ page }) => {
    await page.goto('/');
    const hero = page.getByRole('region', { name: /Outerwear for every day/ });
    await expect(hero.getByRole('img').first()).toBeVisible(); // our own product photo
    const shopNow = hero.getByRole('link', { name: 'Shop now' });
    await expect(shopNow).toBeVisible();
    await shopNow.click();
    await page.waitForURL('**/shop');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('shop');
  });

  test('the header menu lists the categories that have products', async ({ page }) => {
    await page.goto('/');
    const phone = (page.viewportSize()?.width ?? 1280) < 900;
    if (phone) {
      // Full-screen drill-down menu: opens, links to a real category, Escape closes and returns focus.
      const button = page.getByRole('banner').getByRole('button', { name: 'Menu' });
      await button.click();
      const menu = page.getByRole('dialog', { name: 'Menu' });
      await expect(menu.getByRole('link', { name: 'Shirts' })).toHaveAttribute('href', '/shop/shirts');
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(button).toBeFocused();
    } else {
      // Desktop: category links in the header; hovering one opens its panel.
      const nav = page.getByRole('navigation', { name: 'Main' });
      const shirts = nav.getByRole('link', { name: 'Shirts', exact: true });
      await expect(shirts).toHaveAttribute('href', '/shop/shirts');
      await shirts.hover();
      await expect(nav.getByRole('link', { name: 'View all shirts' })).toBeVisible();
      await page.keyboard.press('Escape'); // dismissible without moving the pointer
      await expect(nav.getByRole('link', { name: 'View all shirts' })).toBeHidden();
    }
  });
});
