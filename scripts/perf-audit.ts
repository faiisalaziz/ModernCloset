// Lighthouse (mobile) on the public pages of a RUNNING production build.
//
//   npm run build && npm run start -- --port 3100      (in another terminal)
//   npm run perf:audit                                  (3 runs per page, median)
//   PERF_RUNS=1 PERF_LABEL=after npm run perf:audit     (quicker; reports saved under .perf/after/)
//   PERF_PAGES=home,shop npm run perf:audit             (only some pages)
//
// The bag and checkout are measured with one item in a guest bag, created through the real cart API.
// Reports: .perf/<label>/<page>.json (open in https://googlechrome.github.io/lighthouse/viewer/).
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import puppeteer from 'puppeteer-core';

const BASE = (process.env.PERF_URL ?? 'http://localhost:3100').replace(/\/$/, '');
const RUNS = Math.max(1, Number(process.env.PERF_RUNS ?? 3));
const LABEL = process.env.PERF_LABEL ?? 'latest';
const OUT = join(process.cwd(), '.perf', LABEL);
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'] as const;

async function firstProductPath(): Promise<string> {
  const xml = await (await fetch(`${BASE}/sitemap.xml`)).text();
  const m = xml.match(/<loc>[^<]*?(\/product\/[^<]+)<\/loc>/);
  if (!m) throw new Error('No product in the sitemap: add demo data first (npm run demo:data).');
  return m[1]!;
}

/** A guest bag with one in-stock item, made through the public API like a shopper would. */
async function guestBagCookie(productPath: string): Promise<string | null> {
  const { db } = await import('../src/lib/db');
  const slug = productPath.split('/').pop()!;
  const v = await db.productVariant.findFirst({ where: { isActive: true, product: { slug }, stock: { gt: 0 } }, select: { id: true } });
  await db.$disconnect();
  if (!v) return null;
  const res = await fetch(`${BASE}/api/cart/items`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ variantId: v.id, quantity: 1 }),
  });
  const cookie = res.headers.get('set-cookie')?.match(/mc_cart=[^;]+/)?.[0];
  return res.ok && cookie ? cookie : null;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

async function main() {
  const product = await firstProductPath();
  const cookie = await guestBagCookie(product);
  if (!cookie) console.warn('Could not fill a guest bag: bag and checkout will be measured empty.');
  const pages = [
    { name: 'home', path: '/' },
    { name: 'shop', path: '/shop' },
    { name: 'product', path: product },
    { name: 'cart', path: '/cart', cookie },
    { name: 'checkout', path: '/checkout', cookie },
  ];
  const only = process.env.PERF_PAGES?.split(',').map((x) => x.trim());
  if (only) pages.splice(0, pages.length, ...pages.filter((p) => only.includes(p.name)));
  mkdirSync(OUT, { recursive: true });

  const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless=new', '--no-first-run'] });
  const rows: Record<string, string | number>[] = [];
  try {
    for (const page of pages) {
      const runs: { scores: Record<string, number>; lcp: number; cls: number; tbt: number }[] = [];
      for (let i = 0; i < RUNS; i++) {
        // Bag pages: put the guest-bag cookie in the browser itself (Lighthouse's storage reset would
        // otherwise drop it), and keep storage for that run.
        if (page.cookie) {
          const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${chrome.port}` });
          const [name, value] = page.cookie.split('=') as [string, string];
          await browser.setCookie({ name, value, domain: new URL(BASE).hostname, path: '/', httpOnly: true });
          await browser.disconnect();
        }
        const r = await lighthouse(`${BASE}${page.path}`, {
          port: chrome.port,
          output: 'json',
          logLevel: 'error',
          onlyCategories: [...CATEGORIES],
          disableStorageReset: !!page.cookie,
        });
        if (!r) throw new Error(`Lighthouse returned nothing for ${page.path}`);
        const lhr = r.lhr;
        runs.push({
          scores: Object.fromEntries(CATEGORIES.map((c) => [c, Math.round((lhr.categories[c]?.score ?? 0) * 100)])),
          lcp: Math.round(lhr.audits['largest-contentful-paint']?.numericValue ?? 0),
          cls: Number((lhr.audits['cumulative-layout-shift']?.numericValue ?? 0).toFixed(3)),
          tbt: Math.round(lhr.audits['total-blocking-time']?.numericValue ?? 0),
        });
        if (i === RUNS - 1) writeFileSync(join(OUT, `${page.name}.json`), r.report as string);
      }
      rows.push({
        page: page.name,
        ...Object.fromEntries(CATEGORIES.map((c) => [c, median(runs.map((x) => x.scores[c]!))])),
        'LCP ms': median(runs.map((x) => x.lcp)),
        CLS: median(runs.map((x) => x.cls)),
        'TBT ms': median(runs.map((x) => x.tbt)),
      });
      console.log(`${page.name} done`);
    }
  } finally {
    await chrome.kill();
  }
  console.table(rows);
  writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ base: BASE, runs: RUNS, at: new Date().toISOString(), rows }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
