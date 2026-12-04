// Full-page screenshots of a page at 390 px and 1440 px (for before/after design comparisons).
//   node scripts/screenshot-home.mjs <outDir> [url]        e.g. node scripts/screenshot-home.mjs design-reference/before
// Reduced motion is on so every section is fully drawn (the intro and scroll reveals don't hide anything),
// which also makes before/after images comparable pixel for pixel.
import { mkdirSync } from 'node:fs';
import * as chromeLauncher from 'chrome-launcher';
import puppeteer from 'puppeteer-core';

const out = process.argv[2] ?? 'design-reference/before';
const url = process.argv[3] ?? 'http://localhost:3000/';
mkdirSync(out, { recursive: true });

const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless=new', '--hide-scrollbars'] });
const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${chrome.port}` });
for (const width of [390, 1440]) {
  const page = await browser.newPage();
  await page.setViewport({ width, height: width < 768 ? 844 : 900, deviceScaleFactor: 1, isMobile: width < 768, hasTouch: width < 768 });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
  // Below-the-fold sections use content-visibility:auto (skipped until near the screen); draw them all.
  await page.addStyleTag({ content: '*{content-visibility:visible!important}' });
  // Scroll through once so lazy images load, then back to the top.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
    window.scrollTo(0, 0);
  });
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: `${out}/home-${width}.png`, fullPage: true });
  console.log(`${out}/home-${width}.png`);
  await page.close();
}
await browser.disconnect();
await chrome.kill();
